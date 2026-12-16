import { expect, test } from 'bun:test';
import {
  keepBenchmark,
  rankBenchmarks,
  readBenchmarkHistory,
  scoreBenchmark,
  toBenchmarkSettings,
  type TDesktopBenchmarkProfile
} from '../stream-benchmark-results';

const profile: TDesktopBenchmarkProfile = {
  engine: 'obs',
  resolution: '1080p',
  fps: 60,
  bitrate: 12000,
  codec: 'video/H264',
  contentHint: 'motion'
};

test('stores the applied engine, quality, encoder and score across reloads', () => {
  const result = scoreBenchmark(profile, 57, 1920, 1080, 'qsv');
  const history = keepBenchmark([], result);
  expect(readBenchmarkHistory(JSON.stringify(history))).toEqual([result]);
  expect(toBenchmarkSettings(result.profile)).toEqual({
    width: 1920,
    height: 1080,
    fps: 60,
    bitrateKbps: 12000,
    codec: 'h264',
    contentHint: 'motion'
  });
  const rerun = scoreBenchmark(profile, 60, 1920, 1080, 'qsv');
  expect(keepBenchmark(history, rerun)).toEqual([rerun]);
  expect(readBenchmarkHistory('{"unexpected": true}')).toEqual([]);
});

test('recommends the better score without favoring the selected engine', () => {
  const slow = scoreBenchmark(profile, 25, 1920, 1080, 'qsv');
  const vp9 = scoreBenchmark(
    { ...profile, engine: 'chromium', codec: 'video/VP9' },
    60,
    1920,
    1080
  );
  expect(rankBenchmarks([slow, vp9])[0]).toEqual(vp9);
  const av1 = scoreBenchmark(
    { ...profile, codec: 'video/AV1' },
    60,
    1920,
    1080,
    'qsv'
  );
  const chromiumSlow = scoreBenchmark(vp9.profile, 25, 1920, 1080);
  expect(rankBenchmarks([chromiumSlow, av1])[0]).toEqual(av1);
});
