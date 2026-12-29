import { execFile } from 'node:child_process';
import { release } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { TLeagueWindow } from './league-window';
import { isSteamGame } from './quick-stream-model';

const exec = promisify(execFile);

// Chromium's Windows process-loopback backend is supported on Windows 11.
const supportsWindowsProcessLoopback = (version: string) => {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) return false;

  const major = Number(match[1]);
  const build = Number(match[3]);
  return major > 10 || (major === 10 && build >= 22000);
};

// The OBS helper talks to Windows itself, which can leave a process out since Windows 10 2004.
const getOwnAudioEnv = (
  platform: NodeJS.Platform,
  version: string,
  pid: number
): Record<string, string> => {
  const match = /^10\.\d+\.(\d+)$/.exec(version);

  return platform === 'win32' && match && Number(match[1]) >= 19041
    ? { VIBEKORD_OWN_AUDIO_PID: String(pid) }
    : {};
};

// desktopCapturer's HWND is a decimal native handle, not a process ID.
const getWindowsWindowHandle = (sourceId: string) => {
  const handle = /^window:([1-9]\d{0,15}):0$/.exec(sourceId)?.[1];
  return handle && Number.isSafeInteger(Number(handle)) ? handle : undefined;
};

// Only a real screen-shaped desktopCapturer ID can authorize system audio.
// Keep signed screen indices (Chromium may use a negative sentinel).
const isWindowsScreenSource = (sourceId: string) => {
  const index = /^screen:(-?(?:0|[1-9]\d{0,15})):0$/.exec(sourceId)?.[1];
  return index !== undefined && Number.isSafeInteger(Number(index));
};

const getWindowsAudioDeviceId = (
  sourceId: string,
  version: string,
  pid: number | undefined,
  ownPids: readonly number[]
): string | undefined => {
  if (!supportsWindowsProcessLoopback(version)) return undefined;

  // A monitor with audio explicitly requested is system audio without Electron.
  if (isWindowsScreenSource(sourceId)) return 'loopbackWithoutChrome';

  if (
    !getWindowsWindowHandle(sourceId) ||
    pid === undefined ||
    !Number.isInteger(pid) ||
    pid <= 0 ||
    pid > 0xffffffff ||
    ownPids.includes(pid)
  ) {
    return undefined;
  }

  return `applicationLoopback:${pid}`;
};

// Fixed script. Only the main-process-validated HWND is passed via the child
// environment; no renderer-provided command or executable is evaluated.
const WINDOWS_WINDOW_PID = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class VibekordWindowAudio {
  [DllImport("user32.dll")]
  public static extern bool IsWindow(IntPtr hwnd);
  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
}
'@
$hwnd = [IntPtr]::new([Int64]::Parse($env:VIBEKORD_CAPTURE_HWND))
if (-not [VibekordWindowAudio]::IsWindow($hwnd)) { exit 1 }
[uint32]$owner = 0
$thread = [VibekordWindowAudio]::GetWindowThreadProcessId($hwnd, [ref]$owner)
if ($thread -eq 0 -or $owner -eq 0) { exit 1 }
$target = Get-Process -Id $owner -ErrorAction Stop
# Shared system hosts do not reliably identify an individual application.
if ($target.ProcessName -in @('ApplicationFrameHost', 'svchost', 'dwm')) { exit 1 }
# Recheck the window owner after inspecting the process. A closed/reused HWND
# must not grant audio from a different owner. This is not a permanent PID lease.
[uint32]$confirmed = 0
$thread = [VibekordWindowAudio]::GetWindowThreadProcessId($hwnd, [ref]$confirmed)
if ($thread -eq 0 -or $confirmed -ne $owner -or $target.HasExited) { exit 1 }
$started = $target.StartTime.ToUniversalTime().ToFileTimeUtc()
$executable = $target.Path
if ($target.HasExited) { exit 1 }
[Console]::WriteLine("$owner,$started")
if ($executable) { [Console]::WriteLine($executable) }
`;

const parseWindowsWindowIdentity = (value: string) => {
  const [identity, executable, ...extra] = value.trim().split(/\r?\n/);
  const match = /^([1-9]\d{0,9}),([1-9]\d{0,19})$/.exec(identity);
  if (
    extra.length ||
    !match ||
    Number(match[1]) > 0xffffffff ||
    BigInt(match[2]) > 0xffffffffffffffffn
  )
    return undefined;
  return {
    pid: Number(match[1]),
    started: match[2],
    ...(executable && path.win32.isAbsolute(executable) ? { executable } : {})
  };
};

// for a verified League session, the native watcher only tries Game Capture in the match.
const shouldEnableWindowsGameCapture = (
  identity: ReturnType<typeof parseWindowsWindowIdentity>,
  ownPids: readonly number[],
  leagueRole?: TLeagueWindow['role']
) =>
  Boolean(
    identity &&
    !ownPids.includes(identity.pid) &&
    (leagueRole || isSteamGame({ gameExecutable: identity.executable }))
  );

const resolveWindowsWindowIdentity = async (sourceId: string) => {
  const handle = getWindowsWindowHandle(sourceId);
  if (!handle) return undefined;

  try {
    const { stdout } = await exec(
      path.join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe'
      ),
      ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_WINDOW_PID],
      {
        env: { ...process.env, VIBEKORD_CAPTURE_HWND: handle },
        timeout: 5000,
        windowsHide: true,
        maxBuffer: 64 * 1024
      }
    );
    return parseWindowsWindowIdentity(stdout);
  } catch {
    // Never substitute the desktop mix for a missing or inaccessible owner.
    return undefined;
  }
};

const resolveWindowsAudioDeviceId = async (
  sourceId: string,
  getOwnPids: () => readonly number[]
) => {
  if (process.platform !== 'win32') return undefined;

  const version = release();
  if (!supportsWindowsProcessLoopback(version)) return undefined;

  const identity = await resolveWindowsWindowIdentity(sourceId);
  return getWindowsAudioDeviceId(
    sourceId,
    version,
    identity?.pid,
    getOwnPids()
  );
};

export {
  getOwnAudioEnv,
  getWindowsAudioDeviceId,
  getWindowsWindowHandle,
  parseWindowsWindowIdentity,
  resolveWindowsAudioDeviceId,
  resolveWindowsWindowIdentity,
  shouldEnableWindowsGameCapture,
  supportsWindowsProcessLoopback
};
