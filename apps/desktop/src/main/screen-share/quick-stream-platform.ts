import { execFile } from 'node:child_process';
import { readFile, readlink, realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  isWindowSource,
  parseProcStart,
  parseX11Focus,
  parseX11Pid,
  type TGameWindowIdentity
} from './quick-stream-model';

const exec = promisify(execFile);
const x11 = () =>
  process.platform === 'linux' &&
  process.env.XDG_SESSION_TYPE === 'x11' &&
  !!process.env.DISPLAY &&
  !process.env.WAYLAND_DISPLAY;
export const supportsQuickStream = () => process.platform === 'win32' || x11();
const runXprop = async (args: string[]) =>
  (await exec('/usr/bin/xprop', args, { timeout: 2000, maxBuffer: 16384 }))
    .stdout;

// Fixed script, no shell interpolation or renderer-controlled commands.
const WINDOWS_IDENTITY = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class VibeGameWindow {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
}
'@
if ($env:VIBE_GAME_HWND -eq 'focus') { $h = [VibeGameWindow]::GetForegroundWindow() }
else { $h = [IntPtr]::new([Int64]::Parse($env:VIBE_GAME_HWND)) }
if (-not [VibeGameWindow]::IsWindow($h)) { exit 1 }
[uint32]$owner = 0
if ([VibeGameWindow]::GetWindowThreadProcessId($h, [ref]$owner) -eq 0 -or $owner -eq 0) { exit 1 }
$p = Get-Process -Id $owner -ErrorAction Stop
if (-not $p.Path -or $p.ProcessName -in @('ApplicationFrameHost', 'svchost', 'dwm')) { exit 1 }
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
@{ hwnd = $h.ToInt64().ToString(); pid = $owner; started = $p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString(); exe = $p.Path } | ConvertTo-Json -Compress
`;
const windowsOwner = async (
  hwnd: string
): Promise<TGameWindowIdentity | undefined> => {
  const { stdout } = await exec(
    path.join(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    ),
    ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_IDENTITY],
    {
      env: { ...process.env, VIBE_GAME_HWND: hwnd },
      timeout: 5000,
      windowsHide: true,
      maxBuffer: 16384
    }
  );
  const result = JSON.parse(stdout);
  const sourceId = `window:${result.hwnd}:0`;
  if (
    !isWindowSource(sourceId) ||
    !Number.isSafeInteger(result.pid) ||
    result.pid <= 0 ||
    typeof result.started !== 'string' ||
    !/^\d+$/.test(result.started) ||
    typeof result.exe !== 'string' ||
    !path.win32.isAbsolute(result.exe)
  )
    return;
  return {
    sourceId,
    pid: result.pid,
    started: result.started,
    executable: result.exe,
    gameExecutable: result.exe
  };
};

const linuxOwner = async (
  sourceId: string
): Promise<TGameWindowIdentity | undefined> => {
  const xid = Number(sourceId.split(':')[1]);
  if (xid > 0xffffffff) return;
  const pid = parseX11Pid(
    await runXprop(['-id', `0x${xid.toString(16)}`, '_NET_WM_PID'])
  );
  if (!pid) return;
  const proc = `/proc/${pid}`;
  const started = parseProcStart(await readFile(`${proc}/stat`, 'utf8'));
  if (!started) return;
  const executable = await readlink(`${proc}/exe`);
  if (!path.isAbsolute(executable) || executable.endsWith(' (deleted)')) return;
  let gameExecutable: string | undefined = executable;
  // Wine/Proton can use a common loader for many games. Resolve only the
  // executable in argv[0]; do not inspect environment variables or game memory.
  if (
    /(?:^|\/)(?:wine(?:64)?(?:-preloader)?|wineserver)(?:\.exe)?$/i.test(
      executable
    )
  ) {
    gameExecutable = undefined;
    const argv0 =
      (await readFile(`${proc}/cmdline`, 'utf8')).split('\0')[0] ?? '';
    const candidate = /^z:[\\/]/i.test(argv0)
      ? '/' + argv0.slice(3).replaceAll('\\', '/')
      : argv0;
    if (path.isAbsolute(candidate) && /\.exe$/i.test(candidate)) {
      gameExecutable = await realpath(candidate).catch(() => undefined);
    }
  }
  if (parseProcStart(await readFile(`${proc}/stat`, 'utf8')) !== started)
    return;
  return { sourceId, pid, started, executable, gameExecutable };
};

export const readGameWindow = async (sourceId: string) => {
  if (!isWindowSource(sourceId) || !supportsQuickStream()) return;
  try {
    const owner =
      process.platform === 'win32'
        ? await windowsOwner(sourceId.split(':')[1]!)
        : await linuxOwner(sourceId);
    return owner?.sourceId === sourceId ? owner : undefined;
  } catch {
    return undefined;
  }
};

export const readFocusedGameWindow = async () => {
  if (!supportsQuickStream()) return;
  try {
    if (process.platform === 'win32') return await windowsOwner('focus');
    const sourceId = parseX11Focus(
      await runXprop(['-root', '_NET_ACTIVE_WINDOW'])
    );
    return sourceId ? await readGameWindow(sourceId) : undefined;
  } catch {
    return undefined;
  }
};
