import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { getVideoFrameRate, readPlaybackFrames } from '../video-frame-rate';

const first = { total: 100, dropped: 10, at: 1000 };

test('FPS excludes drops and uses actual elapsed time', () => {
  assert.equal(
    getVideoFrameRate(first, { total: 225, dropped: 15, at: 3000 }),
    60
  );
});

test('a stalled video reports zero rather than stale FPS', () => {
  assert.equal(getVideoFrameRate(first, { ...first, at: 2000 }), 0);
});

test('counter resets, invalid deltas and bad time are not valid FPS', () => {
  for (const last of [
    { total: 90, dropped: 10, at: 2000 },
    { total: 160, dropped: 9, at: 2000 },
    { total: 110, dropped: 30, at: 2000 },
    { total: 160, dropped: 10, at: 1000 },
    { total: NaN, dropped: 10, at: 2000 }
  ]) {
    assert.equal(getVideoFrameRate(first, last), null);
  }
});

test('playback counters are read without a per-frame callback', () => {
  const video = {
    getVideoPlaybackQuality: () => ({
      totalVideoFrames: 100,
      droppedVideoFrames: 10
    })
  } as unknown as HTMLVideoElement;
  assert.deepEqual(readPlaybackFrames(video, 1000), first);
});

test('a permanently zero playback counter allows presented-frame fallback', () => {
  const video = {
    getVideoPlaybackQuality: () => ({
      totalVideoFrames: 0,
      droppedVideoFrames: 0
    })
  } as unknown as HTMLVideoElement;

  assert.equal(readPlaybackFrames(video, 1000), null);
  assert.equal(
    getVideoFrameRate(
      { total: 40, dropped: 0, at: 1000 },
      { total: 100, dropped: 0, at: 2000 }
    ),
    60
  );
});

test('missing, throwing or malformed playback APIs stay unknown', () => {
  for (const video of [
    {},
    {
      getVideoPlaybackQuality: () => {
        throw new Error('unsupported');
      }
    },
    {
      getVideoPlaybackQuality: () => ({
        totalVideoFrames: 4,
        droppedVideoFrames: 5
      })
    }
  ]) {
    assert.equal(
      readPlaybackFrames(video as unknown as HTMLVideoElement, 1000),
      null
    );
  }
});
