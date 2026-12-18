import { test } from 'bun:test';
import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createWarmCapture, warmStartCommand } from '../warm-capture';

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const waitFor = async (condition: () => boolean) => {
  for (let i = 0; i < 200 && !condition(); i++) await tick();
  assert.ok(condition());
};

const fakeChild = (boot = true) => {
  const events = new EventEmitter();
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const state = { exitCode: null as number | null, signalCode: null };
  let input = '';
  stdin.on('data', (data) => {
    input += data.toString();
  });
  const close = () => {
    if (state.exitCode !== null) return;
    state.exitCode = 0;
    stdout.end();
    stderr.end();
    events.emit('close', 0);
  };
  stdin.once('finish', close);
  const child = Object.assign(events, state, {
    stdin,
    stdout,
    stderr,
    get exitCode() {
      return state.exitCode;
    },
    kill: () => {
      close();
      return true;
    }
  }) as unknown as ChildProcess;
  if (boot) queueMicrotask(() => stdout.write('warm\tboot\n'));
  return { child, input: () => input, stdin, close };
};

test('prewarming sends no start request; one matching claim transfers ownership', async () => {
  const entries: ReturnType<typeof fakeChild>[] = [];
  const pool = createWarmCapture(
    () => {
      const entry = fakeChild();
      entries.push(entry);
      return entry.child;
    },
    1000,
    100
  );
  pool.prime('custom:1080p:60');
  pool.prime('custom:1080p:60');
  await waitFor(() => entries.length === 1);
  assert.equal(entries[0].input(), '');
  assert.equal(await pool.claim('custom:1080p:60'), entries[0].child);
  assert.equal(await pool.claim('custom:1080p:60'), undefined);
  await pool.stop();
  assert.equal(entries[0].stdin.writableEnded, false);
  entries[0].stdin.end();
});

test('profile mismatch and a legacy helper are stopped before cold fallback', async () => {
  const entries: ReturnType<typeof fakeChild>[] = [];
  const pool = createWarmCapture(
    () => {
      const entry = fakeChild(entries.length === 0);
      entries.push(entry);
      return entry.child;
    },
    1000,
    100
  );
  pool.prime('720p60');
  await waitFor(() => entries.length === 1);
  assert.equal(await pool.claim('1080p60'), undefined);
  assert.equal(entries[0].stdin.writableEnded, true);
  pool.prime('1080p60');
  await waitFor(() => entries.length === 2);
  assert.equal(await pool.claim('1080p60'), undefined);
  assert.equal(entries[1].stdin.writableEnded, true);
});

test('idle expiry closes the helper without sending capture authorization', async () => {
  let entry: ReturnType<typeof fakeChild> | undefined;
  const pool = createWarmCapture(
    () => {
      entry = fakeChild();
      return entry.child;
    },
    20,
    100
  );
  pool.prime('720p60');
  await waitFor(() => !!entry?.stdin.writableEnded);
  assert.equal(entry?.input(), '');
  assert.equal(await pool.claim('720p60'), undefined);
});

test('activation command stays bounded and cannot inject a second command', () => {
  const request = {
    local: false,
    codec: 'h264',
    bitrate: 8000,
    audio: 'off',
    port: 4321,
    backend: 'auto',
    token: 'a'.repeat(64)
  };
  assert.equal(
    warmStartCommand(request),
    `start\twhip\th264\t8000\toff\t4321\tauto\t\t${request.token}\n`
  );
  assert.equal(
    warmStartCommand({ ...request, target: 'window:1\nstart' }),
    undefined
  );
  assert.equal(
    warmStartCommand({ ...request, target: 'x'.repeat(8192) }),
    undefined
  );
});
