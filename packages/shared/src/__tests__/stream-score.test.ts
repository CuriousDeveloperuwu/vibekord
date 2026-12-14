import { expect, test } from 'bun:test';
import {
  estimateStreamScore,
  type TBenchmarkMeasurement,
  type TBenchmarkSettings
} from '../stream-score';

const settings: TBenchmarkSettings = {
  width: 1920,
  height: 1080,
  fps: 60,
  bitrateKbps: 12000,
  codec: 'h264-high',
  contentHint: 'motion'
};
const measurement: TBenchmarkMeasurement = {
  codec: 'h264-high',
  width: 1920,
  height: 1080,
  encodedFps: 60,
  decodedFps: 60,
  lowFps: 58,
  bitrateKbps: 12000,
  limitationReasons: [],
  durationSeconds: 8
};

test('smooth high resolution with inadequate bitrate is penalized', () => {
  const result = estimateStreamScore(
    { ...settings, width: 3840, height: 2160, fps: 120, bitrateKbps: 4000 },
    {
      ...measurement,
      width: 3840,
      height: 2160,
      encodedFps: 120,
      decodedFps: 120,
      lowFps: 120,
      bitrateKbps: 4000
    }
  );
  expect(result.score).toBeLessThan(3);
});
test('high bitrate does not rescue a slideshow', () => {
  expect(
    estimateStreamScore(
      { ...settings, fps: 30, bitrateKbps: 50000 },
      { ...measurement, encodedFps: 3, decodedFps: 3, lowFps: 3 }
    ).score
  ).toBe(1);
});
test('stable output scores higher than an output with severe dips', () => {
  expect(estimateStreamScore(settings, measurement).score).toBeGreaterThan(9);
  expect(
    estimateStreamScore(settings, { ...measurement, lowFps: 1 }).score
  ).toBeLessThan(3);
});
test('a bandwidth limitation reduces the usable bitrate budget', () => {
  expect(
    estimateStreamScore(settings, {
      ...measurement,
      bitrateKbps: 1000,
      limitationReasons: ['bandwidth']
    }).score
  ).toBeLessThan(4);
});
test('extra bitrate has diminishing returns beyond the budget', () => {
  expect(
    estimateStreamScore({ ...settings, bitrateKbps: 50000 }, measurement).score
  ).toBe(estimateStreamScore(settings, measurement).score);
});
