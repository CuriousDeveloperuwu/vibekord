import { afterEach, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { PluginWorkers } from '../plugin-workers';

const FILES = {
  'add.js':
    'let runs = 0; export default async ({ a, b }) => ({ sum: a + b, runs: ++runs });',
  'env.js': 'export default () => Object.keys(process.env);',
  'loop.js': 'export default (loop) => { while (loop) {} return "done"; };',
  'memory.js':
    'export default () => { const all = []; while (true) all.push(new Uint8Array(4e6).fill(1)); };',
  'throws.js': 'export default () => { throw new Error("no path"); };',
  'exits.js': 'export default () => process.exit(3);',
  'nothing.js': 'export const run = () => {};'
};

describe('plugin workers', () => {
  let pluginPath: string;
  let workers: PluginWorkers;

  const create = <TInput = unknown, TResult = unknown>(
    file: keyof typeof FILES,
    options?: Parameters<PluginWorkers['create']>[1]
  ) => {
    workers = new PluginWorkers(pluginPath);

    return workers.create<TInput, TResult>(file, options);
  };

  beforeAll(async () => {
    pluginPath = await fs.mkdtemp(path.join(os.tmpdir(), 'plugin-workers-'));

    for (const [name, source] of Object.entries(FILES)) {
      await fs.writeFile(path.join(pluginPath, name), source);
    }
  });

  afterEach(() => workers.unload());

  test('should run in order in one process', async () => {
    const worker = create<{ a: number; b: number }>('add.js');

    expect(
      await Promise.all([
        worker.run({ a: 1, b: 2 }),
        worker.run({ a: 3, b: 4 })
      ])
    ).toEqual([
      { sum: 3, runs: 1 },
      { sum: 7, runs: 2 }
    ]);
  });

  test('should not hand over the environment of the server', async () => {
    process.env.SHARKORD_TEST_SECRET = 'secret';

    try {
      const names = await create<null, string[]>('env.js').run(null);

      expect(names).not.toContain('SHARKORD_TEST_SECRET');
    } finally {
      delete process.env.SHARKORD_TEST_SECRET;
    }
  });

  test('should end a run that takes too long and go on with the next', async () => {
    const worker = create<boolean>('loop.js', { timeoutMs: 200 });
    const blocked = worker.run(true);
    const next = worker.run(false);

    await expect(blocked).rejects.toThrow('exceeded its limit of 200ms');
    expect(await next).toBe('done');
  });

  test('should end a run above the memory limit', async () => {
    const worker = create('memory.js', { memoryLimitMb: 128 });

    await expect(worker.run(null)).rejects.toThrow('memory limit of 128 MB');
  });

  test('should pass on errors without ending the process', async () => {
    await expect(create('throws.js').run(null)).rejects.toThrow('no path');
    await expect(create('exits.js').run(null)).rejects.toThrow('code 3');
    await expect(create('nothing.js').run(null)).rejects.toThrow(
      'default export'
    );
  });

  test('should stop a running calculation with its signal and on unload', async () => {
    const worker = create<boolean>('loop.js');
    const controller = new AbortController();
    const aborted = worker.run(true, { signal: controller.signal });

    setTimeout(() => controller.abort(new Error('round over')), 100);
    await expect(aborted).rejects.toThrow('round over');

    const outcomes = Promise.allSettled([worker.run(true), worker.run(false)]);

    setTimeout(workers.unload, 100);

    for (const outcome of await outcomes) {
      expect(outcome).toMatchObject({
        status: 'rejected',
        reason: { message: 'The worker was stopped.' }
      });
    }

    await expect(worker.run(false)).rejects.toThrow('stopped');
    expect(() => workers.create('loop.js')).toThrow('no longer active');
  });

  test('should end when idle, unless it is started again in time', async () => {
    const worker = create<{ a: number; b: number }, { runs: number }>(
      'add.js',
      { idleMs: 1_000 }
    );
    const run = async () => {
      const { runs } = await worker.run({ a: 1, b: 1 });

      return runs;
    };

    await worker.start();
    expect(await run()).toBe(1);

    await Bun.sleep(700);
    await worker.start();
    await Bun.sleep(700);
    expect(await run()).toBe(2);

    // a new process counts from the beginning
    await Bun.sleep(1_300);
    expect(await run()).toBe(1);
  });

  test('should report a file that cannot start', async () => {
    await expect(create('nothing.js').start()).rejects.toThrow(
      'default export'
    );
  });

  test('should refuse files outside the plugin and limits out of range', () => {
    workers = new PluginWorkers(pluginPath);

    expect(() => workers.create('../other/index.js')).toThrow('inside');
    expect(() => workers.create('add.js', { memoryLimitMb: 8 })).toThrow(
      'memoryLimitMb'
    );
    expect(() => workers.create('add.js', { idleMs: 600_001 })).toThrow(
      'idleMs must be from 1000 to 600000'
    );
    expect(() => workers.create('add.js', { timeoutMs: 0 })).toThrow(
      'timeoutMs'
    );
  });
});
