import type {
  TPluginWorker,
  TPluginWorkerOptions,
  TPluginWorkerRunOptions
} from '@sharkord/plugin-sdk';
import path from 'path';
import { pathToFileURL } from 'url';
import { WORKER_HOST_SOURCE, type TWorkerHostMessage } from './worker-host';

const MAX_WORKERS = 4;
const MAX_QUEUED_RUNS = 100;
const DEFAULT_MEMORY_LIMIT_MB = 256;
const MIN_MEMORY_LIMIT_MB = 128;
const MAX_MEMORY_LIMIT_MB = 2_048;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 10 * 60_000;
const START_TIMEOUT_MS = 10_000;
const DEFAULT_IDLE_MS = 60_000;
const MIN_IDLE_MS = 1_000;
const MAX_IDLE_MS = 10 * 60_000;

// the environment of the server can hold secrets, so only what a process needs is passed on
const PASSED_ENV = [
  'PATH',
  'HOME',
  'TMPDIR',
  'TEMP',
  'TMP',
  'SystemRoot',
  'USERPROFILE'
];

type TRun = {
  // only gets the process ready, without calling the plugin
  startOnly?: boolean;
  input?: unknown;
  timeoutMs: number;
  signal?: AbortSignal;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
};

type TProcess = {
  send: (message: { id: number; input: unknown }) => void;
  kill: () => void;
  ready: Promise<void>;
};

const assertRange = (
  name: string,
  value: number,
  min: number,
  max: number
): number => {
  if (!(value >= min && value <= max)) {
    throw new Error(`${name} must be from ${min} to ${max}.`);
  }

  return value;
};

const getWorkerEnv = () => {
  // makes a compiled server binary behave like the bun it contains
  const env: Record<string, string> = { BUN_BE_BUN: '1' };

  for (const name of PASSED_ENV) {
    const value = process.env[name];

    if (value !== undefined) env[name] = value;
  }

  return env;
};

/** one process that takes one run at a time and is replaced when it had to be killed */
class PluginWorker {
  private readonly queue: TRun[] = [];
  private process?: TProcess;
  private active?: {
    id: number;
    settle: (outcome: TWorkerHostMessage) => void;
  };
  private fail?: (error: Error) => void;
  private idleTimer?: ReturnType<typeof setTimeout>;
  private nextId = 1;
  private working = false;
  private stopped = false;

  constructor(
    private readonly entryUrl: string,
    private readonly cwd: string,
    private readonly memoryLimitMb: number,
    private readonly timeoutMs: number,
    private readonly idleMs: number,
    private readonly onStop: () => void
  ) {}

  public run = (
    input: unknown,
    { timeoutMs = this.timeoutMs, signal }: TPluginWorkerRunOptions = {}
  ) => {
    return this.enqueue({ input, timeoutMs, signal });
  };

  public start = async () => {
    await this.enqueue({ startOnly: true, timeoutMs: this.timeoutMs });
  };

  private enqueue = (run: Omit<TRun, 'resolve' | 'reject'>) =>
    new Promise<unknown>((resolve, reject) => {
      if (this.stopped) throw new Error('The worker was stopped.');

      if (this.queue.length >= MAX_QUEUED_RUNS) {
        throw new Error(`A worker queues at most ${MAX_QUEUED_RUNS} runs.`);
      }

      assertRange('timeoutMs', run.timeoutMs, 1, MAX_TIMEOUT_MS);

      this.queue.push({ ...run, resolve, reject });
      this.work();
    });

  public stop = () => {
    if (this.stopped) return;

    this.stopped = true;

    const error = new Error('The worker was stopped.');

    for (const { reject } of this.queue.splice(0)) reject(error);

    this.endProcess(error);
    this.onStop();
  };

  private work = async () => {
    if (this.working) return;

    this.working = true;
    clearTimeout(this.idleTimer);

    for (let run = this.queue.shift(); run; run = this.queue.shift()) {
      try {
        run.resolve(await this.execute(run));
      } catch (error) {
        run.reject(error as Error);
      }
    }

    this.working = false;

    if (this.process) {
      this.idleTimer = setTimeout(
        () => this.endProcess(new Error('The worker was idle.')),
        this.idleMs
      );
      this.idleTimer.unref();
    }
  };

  private execute = async ({ startOnly, input, timeoutMs, signal }: TRun) => {
    signal?.throwIfAborted();

    let timer: ReturnType<typeof setTimeout> | undefined;

    const interrupted = new Promise<never>((_, reject) => {
      this.fail = reject;
    });
    const abort = () =>
      this.endProcess(
        signal?.reason instanceof Error
          ? signal.reason
          : new Error('The run was aborted.')
      );

    signal?.addEventListener('abort', abort);

    try {
      const host = (this.process ??= this.spawn());
      const limitTime = (limitMs: number, message: string) => {
        clearTimeout(timer);
        timer = setTimeout(() => this.endProcess(new Error(message)), limitMs);
      };

      limitTime(START_TIMEOUT_MS, 'The worker did not start in time.');

      await Promise.race([host.ready, interrupted]);

      if (startOnly) return undefined;

      limitTime(timeoutMs, `The run exceeded its limit of ${timeoutMs}ms.`);

      const id = this.nextId++;
      const answer = new Promise<unknown>((resolve, reject) => {
        this.active = {
          id,
          settle: (outcome) => {
            if ('error' in outcome) reject(new Error(outcome.error));
            else if ('result' in outcome) resolve(outcome.result);
            else resolve(undefined);
          }
        };
      });

      host.send({ id, input });

      return await Promise.race([answer, interrupted]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      this.active = undefined;
      this.fail = undefined;
    }
  };

  private endProcess = (error: Error) => {
    const host = this.process;

    clearTimeout(this.idleTimer);

    this.process = undefined;
    host?.kill();
    this.fail?.(error);
  };

  private spawn = (): TProcess => {
    const { promise, resolve } = Promise.withResolvers<void>();

    const child = Bun.spawn(
      [
        process.execPath,
        '-e',
        WORKER_HOST_SOURCE,
        this.entryUrl,
        String(this.memoryLimitMb * 1024 * 1024)
      ],
      {
        cwd: this.cwd,
        env: getWorkerEnv(),
        stdin: 'ignore',
        stdout: 'inherit',
        stderr: 'inherit',
        windowsHide: true,
        serialization: 'advanced',
        ipc: (message: TWorkerHostMessage) => {
          if (this.process !== host) return;

          if ('ready' in message) resolve();
          else if ('failed' in message) {
            this.endProcess(
              new Error(`The worker failed to load: ${message.failed}`)
            );
          } else if (message.id === this.active?.id) {
            this.active.settle(message);
          }
        },
        onExit: (_process, code, signalCode) => {
          // not the current one means it was ended on purpose
          if (this.process !== host) return;

          this.endProcess(
            new Error(
              signalCode
                ? `The worker was killed, most likely above its memory limit of ${this.memoryLimitMb} MB.`
                : `The worker exited with code ${code}.`
            )
          );
        }
      }
    );

    const host: TProcess = {
      send: (message) => child.send(message),
      kill: () => child.kill('SIGKILL'),
      ready: promise
    };

    return host;
  };
}

class PluginWorkers {
  private readonly workers = new Set<PluginWorker>();
  private unloaded = false;

  constructor(private readonly pluginPath: string) {}

  public create = <TInput, TResult>(
    file: string,
    {
      memoryLimitMb = DEFAULT_MEMORY_LIMIT_MB,
      timeoutMs = DEFAULT_TIMEOUT_MS,
      idleMs = DEFAULT_IDLE_MS
    }: TPluginWorkerOptions = {}
  ): TPluginWorker<TInput, TResult> => {
    if (this.unloaded) throw new Error('The plugin is no longer active.');

    if (this.workers.size >= MAX_WORKERS) {
      throw new Error(`A plugin can have at most ${MAX_WORKERS} workers.`);
    }

    assertRange(
      'memoryLimitMb',
      memoryLimitMb,
      MIN_MEMORY_LIMIT_MB,
      MAX_MEMORY_LIMIT_MB
    );
    assertRange('timeoutMs', timeoutMs, 1, MAX_TIMEOUT_MS);

    assertRange('idleMs', idleMs, MIN_IDLE_MS, MAX_IDLE_MS);

    const entryPath = path.resolve(this.pluginPath, file);

    if (!entryPath.startsWith(path.resolve(this.pluginPath) + path.sep)) {
      throw new Error('A worker file must be inside the plugin.');
    }

    const worker = new PluginWorker(
      pathToFileURL(entryPath).href,
      this.pluginPath,
      memoryLimitMb,
      timeoutMs,
      idleMs,
      () => this.workers.delete(worker)
    );

    this.workers.add(worker);

    return {
      run: (input, options) => worker.run(input, options) as Promise<TResult>,
      start: worker.start,
      stop: worker.stop
    };
  };

  public unload = () => {
    this.unloaded = true;

    for (const worker of this.workers) worker.stop();
  };
}

export { PluginWorkers };
