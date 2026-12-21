import type { ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';

const IDLE_TIMEOUT_MS = 120_000;
const STOP_TIMEOUT_MS = 3000;
const MAX_COMMAND_BYTES = 8192;

type TWarmStart = {
  local: boolean;
  codec: string;
  bitrate: number;
  audio: string;
  port: number;
  backend: string;
  target?: string;
  token?: string;
};

// Only the validated main-process capture request uses this private pipe.
const warmStartCommand = (request: TWarmStart) => {
  const fields = [
    'start',
    request.local ? 'local' : 'whip',
    request.codec,
    String(request.bitrate),
    request.audio,
    String(request.port),
    request.backend,
    request.target ?? '',
    request.token ?? ''
  ];
  if (fields.some((field) => /[\t\r\n\0]/.test(field))) return undefined;
  const line = fields.join('\t');
  if (Buffer.byteLength(line) > MAX_COMMAND_BYTES) return undefined;
  return line + '\n';
};

type TIdle = {
  profile: string;
  child: ChildProcess;
  booted: boolean;
  closed: Promise<void>;
  release: () => void;
  expire: ReturnType<typeof setTimeout>;
};

// The warmed child is a one-shot lease. An idle process has no credentials,
// selected source or encoder; it exits on parent death or expiry. A claimed
// child uses the existing capture supervisor, and is never returned to idle.
const createWarmCapture = (
  spawn: (profile: string) => ChildProcess,
  idleMs = IDLE_TIMEOUT_MS,
  stopMs = STOP_TIMEOUT_MS
) => {
  let idle: TIdle | undefined;
  let wanted: string | undefined;
  let draining = Promise.resolve();

  const stop = () => {
    wanted = undefined;
    const entry = idle;
    idle = undefined;
    if (!entry) return draining;
    clearTimeout(entry.expire);
    // Keep draining stdout/stderr until exit so a blocked log cannot prevent
    // OBS cleanup. EOF is also the helper's parent-death mechanism.
    entry.child.stdin?.end();
    const force = setTimeout(() => entry.child.kill('SIGKILL'), stopMs);
    force.unref();
    draining = entry.closed.finally(() => clearTimeout(force));
    return draining;
  };

  const prime = (profile: string) => {
    if (wanted === profile) return;
    void stop();
    wanted = profile;
    void draining.then(() => {
      if (wanted !== profile || idle) return;
      let child: ChildProcess;
      try {
        child = spawn(profile);
      } catch {
        wanted = undefined;
        return;
      }
      const lines = createInterface({ input: child.stdout! });
      let closed!: () => void;
      const done = new Promise<void>((resolve) => {
        closed = resolve;
      });
      let released = false;
      const entry: TIdle = {
        profile,
        child,
        booted: false,
        closed: done,
        expire: setTimeout(() => {
          if (idle === entry) void stop();
        }, idleMs),
        release: () => {
          if (released) return;
          released = true;
          clearTimeout(entry.expire);
          lines.close();
          child.stderr?.off('data', discard);
          child.off('error', ignore);
          child.stdin?.off('error', ignore);
          child.stdout?.off('error', ignore);
          child.stderr?.off('error', ignore);
        }
      };
      entry.expire.unref();
      const discard = () => undefined;
      const ignore = () => undefined;
      child.stderr?.on('data', discard);
      child.on('error', ignore);
      child.stdin?.on('error', ignore);
      child.stdout?.on('error', ignore);
      child.stderr?.on('error', ignore);
      lines.on('line', (line) => {
        if (line === 'warm\tboot') entry.booted = true;
      });
      child.once('close', () => {
        if (idle === entry) {
          idle = undefined;
          wanted = undefined;
        }
        entry.release();
        closed();
      });
      idle = entry;
    });
  };

  const claim = async (profile: string) => {
    await draining;
    const entry = idle;
    // Do not wait for an old or incompatible helper. In particular older
    // developer binaries without the warm protocol still use the cold path.
    if (
      !entry ||
      entry.profile !== profile ||
      !entry.booted ||
      entry.child.exitCode !== null ||
      entry.child.signalCode !== null
    ) {
      await stop();
      return undefined;
    }
    wanted = undefined;
    idle = undefined;
    entry.release();
    // readline.close pauses the stream; the new supervisor immediately
    // attaches its own reader before sending the authorized start command.
    return entry.child;
  };

  return { prime, claim, stop };
};

export { createWarmCapture, warmStartCommand };
