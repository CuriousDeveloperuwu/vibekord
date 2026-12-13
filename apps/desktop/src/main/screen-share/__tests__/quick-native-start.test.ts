import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createQuickNativeStart } from '../quick-native-start';

test('server switch revokes pending OBS start and blocks overlap until settled', async () => {
  const starts = createQuickNativeStart();
  const attempt = starts.begin()!;
  let released = 0;
  const helper = new Promise<void>((resolve) => {
    attempt.signal.addEventListener(
      'abort',
      () => {
        released++;
        resolve();
      },
      { once: true }
    );
  });
  assert.equal(starts.begin(), undefined);
  starts.cancel();
  starts.cancel();
  await helper;
  assert.equal(released, 1);
  assert.equal(attempt.signal.aborted, true);
  assert.equal(starts.begin(), undefined);
  attempt.finish();
  assert.equal(starts.busy(), false);
});

test('completed OBS startup survives later cancellation and old finish cannot clear next startup', () => {
  const starts = createQuickNativeStart();
  const first = starts.begin()!;
  first.finish();
  starts.cancel();
  assert.equal(first.signal.aborted, false);
  const second = starts.begin()!;
  first.finish();
  assert.equal(starts.busy(), true);
  starts.cancel();
  assert.equal(second.signal.aborted, true);
  assert.equal(first.signal.aborted, false);
  second.finish();
  assert.equal(starts.busy(), false);
});
