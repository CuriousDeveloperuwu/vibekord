import { expect, test } from 'bun:test';
import {
  createNativeProgressMeter,
  parseNativeProgress
} from '../native-progress';

const sample = (elapsedMs: number, encodedFrames: number, sentBytes = 0) => ({
  elapsedMs,
  encodedFrames,
  sentBytes,
  attemptedFrames: encodedFrames,
  laggedFrames: 0
});

test('parses only complete progress lines', () => {
  expect(
    parseNativeProgress('managed\tprogress\t1000\t60\t5000\t61\t1')
  ).toEqual({
    elapsedMs: 1000,
    encodedFrames: 60,
    sentBytes: 5000,
    attemptedFrames: 61,
    laggedFrames: 1
  });
  expect(parseNativeProgress('managed\tprogress\t1\t2\t3')).toBeUndefined();
  expect(
    parseNativeProgress('managed\tprogress\t1\t2\t3\t4\t-5')
  ).toBeUndefined();
});

test('smooths single-frame jitter but follows a real drop', () => {
  const meter = createNativeProgressMeter();

  expect(meter.observe(sample(1000, 59, 500_000))).toEqual({
    encodedFps: 59,
    sentKbps: 4000
  });
  meter.observe(sample(2000, 120));
  expect(meter.observe(sample(3000, 180))?.encodedFps).toBe(60);
  // the encoder drops to 30 fps
  meter.observe(sample(4000, 210));
  meter.observe(sample(5000, 240));
  expect(meter.observe(sample(6000, 270))?.encodedFps).toBe(30);
});

test('handles a stalled encoder, late and repeated reports', () => {
  const meter = createNativeProgressMeter();

  meter.observe(sample(1000, 60));
  expect(meter.observe(sample(1000, 60))).toBeUndefined();
  expect(meter.observe(sample(11_000, 60))?.encodedFps).toBe(0);
});
