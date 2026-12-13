import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { parseQuickStreamProfile } from '../quick-stream-model';

const quality = {
  screenResolution: '1080p',
  screenFramerate: 60,
  screenCodec: 'video/H264',
  screenBitrate: 8000,
  screenContentHint: 'motion'
};

test('preserves the existing accepted numeric bounds and codec whitelist', () => {
  for (const screenCodec of [
    'auto',
    'video/VP8',
    'video/VP9',
    'video/H264',
    'video/H264-high',
    'video/AV1'
  ]) {
    for (const [screenFramerate, screenBitrate] of [
      [1, 1],
      [240, 100000]
    ]) {
      const profile = {
        ...quality,
        screenCodec,
        screenFramerate,
        screenBitrate
      };
      assert.deepEqual(parseQuickStreamProfile(profile), profile);
    }
  }
});

test('rejects untyped, coercible or nonfinite quality fields', () => {
  for (const bad of [
    { screenResolution: ['1080p'] },
    { screenCodec: { value: 'video/H264' } },
    { screenCodec: 'video/h264' },
    { screenFramerate: '60' },
    { screenFramerate: 60.5 },
    { screenFramerate: 0 },
    { screenBitrate: Infinity },
    { screenBitrate: 0 },
    { screenBitrate: 8000.5 },
    { screenContentHint: null }
  ]) {
    assert.equal(parseQuickStreamProfile({ ...quality, ...bad }), undefined);
  }
  assert.equal(parseQuickStreamProfile(null), undefined);
  assert.equal(parseQuickStreamProfile([]), undefined);
});

test('strips unrelated data from validated profiles', () => {
  assert.deepEqual(
    parseQuickStreamProfile({
      ...quality,
      shareSystemAudio: true,
      microphoneId: 'private',
      sourceId: 'window:42:0'
    }),
    quality
  );
});
