import { describe, expect, test } from 'bun:test';
import {
  createSpeakingDetector,
  getLevelDb,
  HOLD_MS
} from '../speaking-detector';

const STEP_MS = 50;

const run = (levels: number[]) => {
  const detector = createSpeakingDetector();

  return levels.map((level, i) => detector.observe(level, i * STEP_MS));
};
const repeat = (level: number, ms: number) =>
  Array.from({ length: ms / STEP_MS }, () => level);

test('measures the waveform level without a constant offset', () => {
  const sine = Float32Array.from(
    { length: 4800 },
    (_, i) => 0.1 * Math.sin((2 * Math.PI * 200 * i) / 48_000) + 0.5
  );

  expect(getLevelDb(sine)).toBeCloseTo(-23, 0);
  expect(getLevelDb(new Float32Array(128))).toBe(-Infinity);
  expect(getLevelDb(new Float32Array())).toBe(-Infinity);
});

describe('speaking detector', () => {
  test('stays off for silence and comfort noise', () => {
    expect(
      run([...repeat(-Infinity, 1000), ...repeat(-70, 5000)])
    ).not.toContain(true);
  });

  test('shows a quiet voice at once', () => {
    expect(run([...repeat(-Infinity, 1000), -50]).at(-1)).toBe(true);
  });

  test('does not flicker between syllables', () => {
    const speech = Array.from({ length: 20 }, () => [
      ...repeat(-35, 200),
      ...repeat(-Infinity, 250)
    ]).flat();

    expect(run(speech)).not.toContain(false);
  });

  test('turns off shortly after the last word', () => {
    const result = run([...repeat(-30, 500), ...repeat(-Infinity, 1000)]);
    const offAfter = result.slice(500 / STEP_MS).indexOf(false) * STEP_MS;

    expect(offAfter).toBeGreaterThan(0);
    expect(offAfter).toBeLessThanOrEqual(HOLD_MS + STEP_MS);
  });

  test('learns constant background noise but still hears speech over it', () => {
    const result = run([
      ...repeat(-50, 10_000),
      ...repeat(-32, 500),
      ...repeat(-50, 2000)
    ]);
    const at = (ms: number) => result[ms / STEP_MS - 1];

    expect(at(10_000)).toBe(false);
    expect(at(10_500)).toBe(true);
    expect(at(12_500)).toBe(false);
  });

  test('never hides loud continuous sound such as music', () => {
    expect(run(repeat(-30, 60_000))).not.toContain(false);
  });
});
