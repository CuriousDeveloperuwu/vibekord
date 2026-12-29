import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const RUN_OPTIONS = {
  timeout: 10_000,
  maxBuffer: 16 * 1024 * 1024,
  windowsHide: true
};

const JAVA = /^javaw?$/i;
// its libraries are part of the command, also with mods and other launchers
const MINECRAFT = /minecraft|mojang/i;
const WINDOWS_SCRIPT =
  'Get-CimInstance Win32_Process -Filter "Name=\'java.exe\' OR Name=\'javaw.exe\'" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }';

/** one line per program: its id, then its command */
const parseCommands = (output: string) =>
  output.split(/\r?\n/).flatMap((line) => {
    const [, pid, command = ''] = /^\s*(\d+)\s+(.*)$/.exec(line) ?? [];

    return pid && MINECRAFT.test(command) ? [Number(pid)] : [];
  });

const readLinuxPids = async (pids: number[]) => {
  const found = await Promise.all(
    pids.map(async (pid) => {
      const command = await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(
        () => ''
      );

      return MINECRAFT.test(command) ? [pid] : [];
    })
  );

  return found.flat();
};

const readWindowsPids = async () => {
  const { stdout } = await run(
    path.join(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    ),
    ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_SCRIPT],
    RUN_OPTIONS
  );

  return parseCommands(stdout);
};

const readMacPids = async (pids: number[]) => {
  const { stdout } = await run(
    '/bin/ps',
    ['-ww', '-o', 'pid=,command=', '-p', pids.join(',')],
    RUN_OPTIONS
  );

  return parseCommands(stdout);
};

const readPids = async (pids: number[]) => {
  if (process.platform === 'linux') return readLinuxPids(pids);
  if (process.platform === 'win32') return readWindowsPids();
  if (process.platform === 'darwin') return readMacPids(pids);

  return [];
};

/**
 * Minecraft runs as java like many other programs, and a world opened to lan has another
 * port every time. Only its command tells it apart, which never leaves this computer.
 */
const findMinecraftPids = async (
  programs: readonly { pid: number; process: string }[]
): Promise<ReadonlySet<number>> => {
  const pids = programs
    .filter((program) => JAVA.test(program.process))
    .map(({ pid }) => pid);

  if (pids.length === 0) return new Set();

  // it is still offered, only without its name
  return new Set(await readPids([...new Set(pids)]).catch(() => []));
};

export { findMinecraftPids, parseCommands };
