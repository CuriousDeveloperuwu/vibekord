import { describe, expect, test } from 'bun:test';
import {
  getStreamPlaybackLevels,
  normalizeStreamVolume
} from '../stream-volume';

describe('stream volume', () => {
  test('clamps and rounds persisted and user-provided volume', () => {
    expect(normalizeStreamVolume(-10)).toBe(0);
    expect(normalizeStreamVolume(150.4)).toBe(150);
    expect(normalizeStreamVolume(350)).toBe(200);
    expect(normalizeStreamVolume(NaN)).toBe(100);
  });

  test('uses native attenuation through 100 percent', () => {
    expect(getStreamPlaybackLevels(0, true)).toEqual({
      elementVolume: 0,
      gain: 1
    });
    expect(getStreamPlaybackLevels(50, true)).toEqual({
      elementVolume: 0.5,
      gain: 1
    });
    expect(getStreamPlaybackLevels(100, true)).toEqual({
      elementVolume: 1,
      gain: 1
    });
  });

  test('amplifies above 100 percent without exceeding the HTML volume limit', () => {
    expect(getStreamPlaybackLevels(150, true)).toEqual({
      elementVolume: 1,
      gain: 1.5
    });
    expect(getStreamPlaybackLevels(200, true)).toEqual({
      elementVolume: 1,
      gain: 2
    });
  });

  test('uses native full volume if Web Audio is unavailable', () => {
    expect(getStreamPlaybackLevels(200, false)).toEqual({
      elementVolume: 1,
      gain: 1
    });
  });
});
