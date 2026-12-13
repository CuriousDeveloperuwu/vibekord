import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  createQuickSessionGuard,
  stopOwnedQuickNativeCapture
} from '../quick-stream-lifecycle';

test('same channel after a reconnect is not the original session', () => {
  let channel: number | undefined = 42;
  const original = {};
  let transport: object | undefined = original;
  const guard = createQuickSessionGuard(
    () => channel,
    () => transport
  );
  assert.equal(guard.isCurrent(), true);
  transport = {};
  assert.equal(guard.isCurrent(), false);
  transport = original;
  assert.equal(guard.isCurrent(), false);
  channel = undefined;
  assert.equal(
    createQuickSessionGuard(
      () => channel,
      () => transport
    ).isCurrent(),
    false
  );
});

test('late picker result cannot start after voice channel changes', async () => {
  let channel = 42;
  const transport = {};
  const guard = createQuickSessionGuard(
    () => channel,
    () => transport
  );
  let resolve!: () => void;
  const picker = new Promise<void>((done) => {
    resolve = done;
  });
  let started = false;
  const start = picker.then(() => {
    if (guard.isCurrent()) started = true;
  });
  channel = 43;
  assert.equal(guard.isCurrent(), false);
  channel = 42;
  resolve();
  await start;
  assert.equal(started, false);
});

test('failed OBS stop keeps exact capture ID and retry clears it', async () => {
  const original = { captureId: 'original' };
  let owner: typeof original | undefined = original;
  const ids: string[] = [];
  const clear = () => {
    owner = undefined;
  };
  await assert.rejects(
    stopOwnedQuickNativeCapture(
      original,
      () => owner,
      clear,
      async (id) => {
        ids.push(id);
        throw new Error('IPC failed');
      }
    )
  );
  assert.equal(owner, original);
  assert.equal(
    await stopOwnedQuickNativeCapture(
      original,
      () => owner,
      clear,
      async (id) => {
        ids.push(id);
        return true;
      }
    ),
    true
  );
  assert.equal(owner, undefined);
  assert.deepEqual(ids, ['original', 'original']);
});

test('late OBS stop response must not clear a replacement owner', async () => {
  const original = { captureId: 'old' };
  const replacement = { captureId: 'new' };
  let owner = original;
  let resolve!: (value: boolean) => void;
  const pending = stopOwnedQuickNativeCapture(
    original,
    () => owner,
    () => {
      throw new Error('cleared replacement');
    },
    () =>
      new Promise<boolean>((done) => {
        resolve = done;
      })
  );
  owner = replacement;
  resolve(false);
  assert.equal(await pending, false);
  assert.equal(owner, replacement);
});

test('already-exited exact native capture clears stale ownership', async () => {
  const original = { captureId: 'exited' };
  let owner: typeof original | undefined = original;
  assert.equal(
    await stopOwnedQuickNativeCapture(
      original,
      () => owner,
      () => {
        owner = undefined;
      },
      async () => false
    ),
    false
  );
  assert.equal(owner, undefined);
});
