import { describe, expect, test } from 'bun:test';
import {
  defaultPresentation,
  fitInside,
  getCrop,
  getCropLayout,
  getPassPlan,
  getRenderSize,
  isTargetCropActive,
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

  test('scales the decoded video uniformly beyond the clipping frame', () => {
    const source = { width: 3440, height: 1440 };
    const crop = getCrop(source, { ...defaultPresentation, ratio: '16:9' });
    if (!crop) throw new Error('Missing crop');
    expect(getCropLayout(source, crop, { width: 1280, height: 720 })).toEqual({
      frame: { width: 1280, height: 720 },
      video: { width: 1720, height: 720, left: -220, top: 0 }
    });

    const vertical = getCrop(
      { width: 1920, height: 1080 },
      { ...defaultPresentation, ratio: '21:9', y: 100 }
    );
    if (!vertical) throw new Error('Missing crop');
    expect(
      getCropLayout({ width: 1920, height: 1080 }, vertical, {
        width: 960,
        height: 600
      })
    ).toEqual({
      frame: { width: 960, height: 411.5 },
      video: { width: 960, height: 540, left: 0, top: -128.5 }
    });
  });

  test('removes encoded black bars before cropping to the target aspect', () => {
    const source = { width: 1920, height: 1080 };
    const prefs = { ...defaultPresentation, contentRatio: '21:9' as const };
    expect(getCrop(source, prefs)).toEqual({
      width: 1920,
      height: 823,
      left: 0,
      top: 129
    });
    expect(getCrop(source, { ...prefs, ratio: '16:9' })).toEqual({
      width: 1463,
      height: 823,
      left: 229,
      top: 129
    });
    expect(getCrop(source, { ...prefs, ratio: '16:9', x: 100 })).toEqual({
      width: 1463,
      height: 823,
      left: 457,
      top: 129
    });
    expect(getCrop(source, { ...prefs, contentRatio: '4:3' })).toEqual({
      width: 1440,
      height: 1080,
      left: 240,
      top: 0
    });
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
        contentRatio: 'broken',
        sharpness: Infinity,
        x: -1,
        y: 251
      })
    ).toEqual({ ...defaultPresentation, x: 0, y: 100 });
    expect(
      normalizePresentation({
        mode: 'nis',
        ratio: '4:3',
        contentRatio: '21:9',
        sharpness: 42.6
      })
    ).toEqual({
      ...defaultPresentation,
      mode: 'nis',
      ratio: '4:3',
      contentRatio: '21:9',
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
    expect(
      getRenderSize(
        source,
        { width: 7680, height: 4320 },
        2,
        5,
        8192,
        1920 * 1080
      )
    ).toEqual(source);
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

describe('automatic source geometry', () => {
  const output = { width: 1920, height: 1080 };
  const wide = { width: 3440, height: 1440 };
  const normal = { width: 1280, height: 720 };
  test('removes only OBS padding in original mode for an ultrawide viewer', () => {
    expect(getCrop(output, defaultPresentation, wide)).toEqual({
      width: 1920,
      height: 804,
      left: 0,
      top: 138
    });
    expect(getCrop(output, defaultPresentation, normal)).toEqual({
      width: 1920,
      height: 1080,
      left: 0,
      top: 0
    });
  });
  test('temporarily bypasses a matching target, then resumes without changing preferences', () => {
    const prefs = { ...defaultPresentation, ratio: '16:9' as const };
    const first = getCrop(output, prefs, wide);
    expect(isTargetCropActive(output, prefs, wide)).toBe(true);
    expect(first?.width).toBe(1429);
    expect(isTargetCropActive(output, prefs, normal)).toBe(false);
    expect(getCrop(output, prefs, normal)).toEqual({
      ...output,
      left: 0,
      top: 0
    });
    expect(getCrop(output, prefs, wide)).toEqual(first);
    expect(isTargetCropActive(output, prefs, wide)).toBe(true);
    expect(prefs.ratio).toBe('16:9');
  });
  test('manual off is never turned back on; actual metadata beats old guesses', () => {
    const off = { ...defaultPresentation, contentRatio: '21:9' as const };
    expect(isTargetCropActive(output, off, wide)).toBe(false);
    expect(isTargetCropActive(output, off, normal)).toBe(false);
    expect(getCrop(output, off, normal)).toEqual({
      ...output,
      left: 0,
      top: 0
    });
    expect(getCrop(wide, { ...defaultPresentation, ratio: '21:9' })).toEqual({
      ...wide,
      left: 0,
      top: 0
    });
  });
  test('invalid geometry uses the decoded image and retains legacy fallback', () => {
    expect(
      getCrop(output, defaultPresentation, { width: 0, height: 3 })
    ).toEqual({
      ...output,
      left: 0,
      top: 0
    });
    expect(
      getCrop(output, { ...defaultPresentation, contentRatio: '21:9' })?.height
    ).toBe(823);
  });
});

test('portrait crop is centered and survives matching source geometry', () => {
  const prefs = { ...defaultPresentation, ratio: '9:16' as const };
  expect(getCrop({ width: 1920, height: 1080 }, prefs)).toEqual({
    left: 656,
    top: 0,
    width: 608,
    height: 1080
  });
  expect(isTargetCropActive({ width: 1080, height: 1920 }, prefs)).toBe(false);
  expect(isTargetCropActive({ width: 1920, height: 1080 }, prefs)).toBe(true);
  expect(normalizePresentation(prefs).ratio).toBe('9:16');
});
