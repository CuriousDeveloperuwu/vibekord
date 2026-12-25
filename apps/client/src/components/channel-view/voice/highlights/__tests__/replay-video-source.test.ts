import { expect, test } from 'bun:test';
import { createFramePacer, fitReplaySize } from '../replay-video-source';

const count = (fps: number, jitterUs = 0) => {
  const isDue = createFramePacer(60);
  let kept = 0;
  for (let i = 0; i < fps * 10; i++) {
    const jitter = i % 2 ? jitterUs : -jitterUs;
    if (isDue((i * 1_000_000) / fps + jitter)) kept++;
  }
  return kept / 10;
};

test('keeps every frame up to 60 fps, even with jitter', () => {
  expect(count(24)).toBe(24);
  expect(count(30, 3000)).toBe(30);
  expect(count(60)).toBe(60);
  expect(count(60, 1500)).toBe(60);
});

test('limits faster streams to about 60 fps', () => {
  for (const fps of [90, 120, 144, 165, 240]) {
    expect(count(fps)).toBeGreaterThan(44);
    expect(count(fps)).toBeLessThanOrEqual(62);
  }
});

test('recovers when a source starts a new timeline', () => {
  const isDue = createFramePacer(60);

  expect(isDue(50_000_000)).toBe(true);
  expect(isDue(0)).toBe(true);
  expect(isDue(3000)).toBe(false);
});

test('only shrinks streams above 1080p and keeps their shape', () => {
  expect(fitReplaySize(1280, 720)).toEqual({ width: 1280, height: 720 });
  expect(fitReplaySize(2560, 1440)).toEqual({ width: 1920, height: 1080 });
  expect(fitReplaySize(3440, 1440)).toEqual({ width: 1920, height: 802 });
  expect(fitReplaySize(1080, 1920)).toEqual({ width: 606, height: 1080 });
});
