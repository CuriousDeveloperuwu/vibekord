import { describe, expect, test } from 'bun:test';
import {
  defaultPresentation,
  fitInside,
  getCrop,
  getPassPlan,
  getRenderSize,
  needsUpscale,
  normalizePresentation
} from '../model';

describe('local stream presentation', () => {
  test('defaults to the original unprocessed stream', () => {
    expect(normalizePresentation(null)).toEqual(defaultPresentation);
    expect(getCrop({ width: 3440, height: 1440 }, defaultPresentation)).toEqual(
      {
        left: 0,
        top: 0,
        width: 3440,
        height: 1440
      }
    );
  });

  test('crops ultrawide to 16:9 without stretching, centered or aligned', () => {
    const source = { width: 3440, height: 1440 };
    const prefs = { ...defaultPresentation, ratio: '16:9' as const };
    expect(getCrop(source, prefs)).toEqual({
      left: 440,
      top: 0,
      width: 2560,
      height: 1440
    });
    expect(getCrop(source, { ...prefs, x: 0 })?.left).toBe(0);
    expect(getCrop(source, { ...prefs, x: 100 })?.left).toBe(880);
  });

  test('crops vertically when the target is wider', () => {
    const crop = getCrop(
      { width: 1920, height: 1080 },
      {
        ...defaultPresentation,
        ratio: '21:9',
        y: 100
      }
    );
    expect(crop).toEqual({ left: 0, top: 257, width: 1920, height: 823 });
  });

  test('keeps all crop pixels inside odd sized and tiny frames', () => {
    for (const source of [
      { width: 1279, height: 719 },
      { width: 1, height: 1 }
    ]) {
      for (const ratio of ['original', '16:9', '21:9', '4:3', '1:1'] as const) {
        const crop = getCrop(source, {
          ...defaultPresentation,
          ratio,
          x: 100,
          y: 100
        });
        expect(crop).not.toBeNull();
        if (!crop) continue;
        expect(crop.width).toBeGreaterThan(0);
        expect(crop.height).toBeGreaterThan(0);
        expect(crop.left + crop.width).toBeLessThanOrEqual(source.width);
        expect(crop.top + crop.height).toBeLessThanOrEqual(source.height);
      }
    }
    expect(getCrop({ width: 0, height: 1080 }, defaultPresentation)).toBeNull();
  });

  test('validates persisted enums, finite numbers and bounds', () => {
    expect(
      normalizePresentation({
        mode: 'dlss',
        ratio: 'broken',
        sharpness: Infinity,
        x: -1,
        y: 251
      })
    ).toEqual({ ...defaultPresentation, x: 0, y: 100 });
    expect(
      normalizePresentation({ mode: 'nis', ratio: '4:3', sharpness: 42.6 })
    ).toEqual({
      ...defaultPresentation,
      mode: 'nis',
      ratio: '4:3',
      sharpness: 43
    });
  });

  test('fits to display and caps local rendering by pixels, scale and GPU limits', () => {
    const source = { width: 1920, height: 1080 };
    expect(fitInside(source, { width: 2560, height: 1080 })).toEqual(source);
    expect(
      getRenderSize(source, { width: 1280, height: 720 }, 1, 1, 4096)
    ).toEqual({
      width: 1280,
      height: 720
    });
    expect(
      getRenderSize(source, { width: 7680, height: 4320 }, 2, 5, 8192)
    ).toEqual({
      width: 3840,
      height: 2160
    });
    expect(
      getRenderSize(source, { width: 7680, height: 4320 }, 2, 5, 1024)
    ).toEqual({
      width: 1024,
      height: 576
    });
    expect(needsUpscale(source, { width: 2560, height: 1440 })).toBe(true);
    expect(needsUpscale(source, source)).toBe(false);
    expect(needsUpscale(source, { width: 1280, height: 720 })).toBe(false);
  });

  test('selects real scaling and sharpening passes for the current size', () => {
    const source = { width: 1920, height: 1080 };
    const up = { width: 2560, height: 1440 };
    const down = { width: 1280, height: 720 };
    const nis = { ...defaultPresentation, mode: 'nis' as const };
    const fsr = { ...defaultPresentation, mode: 'fsr' as const };
    const cas = { ...defaultPresentation, mode: 'cas' as const };
    expect(getPassPlan(source, up, nis)).toEqual(['nis']);
    expect(getPassPlan(source, down, nis)).toEqual(['bilinear', 'nis']);
    expect(getPassPlan(source, up, fsr)).toEqual(['easu', 'rcas']);
    expect(getPassPlan(source, source, fsr)).toEqual(['rcas']);
    expect(getPassPlan(source, source, cas)).toEqual(['cas']);
    expect(getPassPlan(source, up, { ...fsr, sharpness: 0 })).toEqual(['easu']);
    expect(getPassPlan(source, down, cas)).toEqual(['bilinear', 'cas']);
    expect(getPassPlan(source, up, defaultPresentation)).toEqual(['bilinear']);
  });
});
