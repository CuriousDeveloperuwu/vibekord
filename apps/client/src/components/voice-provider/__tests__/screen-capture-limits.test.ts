import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { limitScreenCapture } from '../screen-capture-limits';

const limits = { width: 1920, height: 1080, frameRate: 60 };
const setup = (initial: MediaTrackSettings, mode = 'apply') => {
  let settings = { ...initial };
  const calls: MediaTrackConstraints[] = [];
  const track = {
    getSettings: () => ({ ...settings }),
    getConstraints: () => ({ cursor: 'motion', width: 3840 }),
    applyConstraints: async (constraints: MediaTrackConstraints) => {
      calls.push(constraints);
      if (mode === 'reject') throw new Error('Unsupported constraints');
      if (mode === 'apply') settings = { ...limits };
    }
  };
  return { track, calls };
};

test('oversized capture is bounded before encode without a new track', async () => {
  const { track, calls } = setup({ width: 3840, height: 2160, frameRate: 120 });
  const result = await limitScreenCapture(track, limits);
  assert.equal(result.status, 'requested');
  assert.deepEqual(result.before, {
    width: 3840,
    height: 2160,
    frameRate: 120
  });
  assert.deepEqual(result.after, limits);
  assert.deepEqual(calls, [
    {
      cursor: 'motion',
      width: { ideal: 1920, max: 1920 },
      height: { ideal: 1080, max: 1080 },
      frameRate: { ideal: 60, max: 60 }
    }
  ]);
});

test('already bounded or smaller capture is not reconfigured', async () => {
  const { track, calls } = setup({ width: 1280, height: 720, frameRate: 30 });
  assert.equal((await limitScreenCapture(track, limits)).status, 'unchanged');
  assert.equal(calls.length, 0);
});

test('framerate overshoot alone also requests a capture bound', async () => {
  const { track, calls } = setup({ ...limits, frameRate: 144 });
  assert.equal((await limitScreenCapture(track, limits)).status, 'requested');
  assert.equal(calls.length, 1);
});

test('unknown browser settings do not cause speculative reconfiguration', async () => {
  const { track, calls } = setup({});
  const result = await limitScreenCapture(track, limits);
  assert.equal(result.status, 'unchanged');
  assert.equal(result.after.width, undefined);
  assert.equal(calls.length, 0);
});

test('a rejected envelope leaves the same track usable', async () => {
  const initial = { width: 3840, height: 2160, frameRate: 60 };
  const { track, calls } = setup(initial, 'reject');
  const result = await limitScreenCapture(track, limits);
  assert.equal(result.status, 'rejected');
  assert.deepEqual(result.after, initial);
  assert.equal(calls.length, 1);
});

test('an accepted but ignored envelope is not reported as honored', async () => {
  const { track } = setup({ ...limits, width: 3840 }, 'ignore');
  assert.equal((await limitScreenCapture(track, limits)).status, 'not-honored');
});

test('invalid limits do not request new constraints', async () => {
  const { track, calls } = setup({ ...limits, width: 3840 });
  assert.equal(
    (await limitScreenCapture(track, { ...limits, frameRate: NaN })).status,
    'invalid-limits'
  );
  assert.equal(calls.length, 0);
});
