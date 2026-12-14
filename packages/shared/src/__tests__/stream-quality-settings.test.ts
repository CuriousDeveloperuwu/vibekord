import { describe, expect, test } from 'bun:test';
import {
  isNativeCaptureSettingsProfile,
  isNativeScreenCodec,
  nativeCaptureSettings
} from '../native-capture';
import {
  clampStreamBitrate,
  parseStreamNumber,
  snapStreamNumber,
  streamBitrateBounds
} from '../stream-quality-settings';

describe('unified stream quality', () => {
  test('decimal input accepts comma and period, including leading decimals', () => {
    for (const raw of ['51,1', '51.1'])
      expect(parseStreamNumber(raw, true)).toBe(51.1);
    for (const raw of ['.1', ',1'])
      expect(parseStreamNumber(raw, true)).toBe(0.1);
    expect(parseStreamNumber(' 16,5 ', true)).toBe(16.5);
  });
  test('FPS input is integer only; malformed input cannot be parsed as a prefix', () => {
    expect(parseStreamNumber('82', false)).toBe(82);
    for (const raw of [
      '',
      '82,5',
      '82.5',
      '1e2',
      '1 000',
      'NaN',
      '12fps',
      '1,2.3',
      '-2'
    ]) {
      expect(parseStreamNumber(raw, false)).toBeUndefined();
    }
    for (const raw of ['', '1,2.3', '1e2', '1 000', 'Infinity', '-1', '.'])
      expect(parseStreamNumber(raw, true)).toBeUndefined();
  });
  test('snaps bitrate to 100 kbit/s and keeps FPS integral', () => {
    expect(snapStreamNumber(51.1 * 1000, 100, 100000, 100)).toBe(51100);
    expect(snapStreamNumber(16549, 100, 100000, 100)).toBe(16500);
    expect(snapStreamNumber(82, 1, 240, 1)).toBe(82);
  });
  test('zero cap is unlimited, real server limits constrain both capture engines', () => {
    expect(streamBitrateBounds(0)).toEqual({
      min: 100,
      max: 100000,
      supported: true
    });
    expect(clampStreamBitrate(51100, 16099999)).toBe(16000);
    expect(clampStreamBitrate(51100, 16099999, true)).toBe(16000);
    expect(streamBitrateBounds(499000, true).supported).toBe(false);
    expect(streamBitrateBounds(50000)).toEqual({
      min: 50,
      max: 50,
      supported: true
    });
  });
  test('native capture consumes the common quality values and rejects incompatible codecs', () => {
    const settings = {
      screenResolution: '1440p',
      screenFramerate: 82,
      screenCodec: 'video/AV1',
      screenBitrate: 51100
    };
    expect(nativeCaptureSettings(settings)).toEqual({
      profile: 'custom:1440p:82',
      codec: 'av1',
      bitrate: 51100
    });
    expect(
      nativeCaptureSettings({ ...settings, screenCodec: 'auto' })?.codec
    ).toBe('h264');
    for (const codec of ['video/VP9', 'video/VP8', 'video/H264-high'])
      expect(
        nativeCaptureSettings({ ...settings, screenCodec: codec })
      ).toBeNull();
    for (const fps of [0, 1.5, 241, NaN])
      expect(
        nativeCaptureSettings({ ...settings, screenFramerate: fps })
      ).toBeNull();
  });
  test('the native codec filter matches the supported capture settings', () => {
    const codecs = [
      'auto',
      'video/VP8',
      'video/VP9',
      'video/H264',
      'video/H264-high',
      'video/AV1'
    ];
    expect(codecs.filter(isNativeScreenCodec)).toEqual([
      'auto',
      'video/H264',
      'video/AV1'
    ]);
  });
  test('custom native IDs cannot encode arbitrary arguments', () => {
    expect(isNativeCaptureSettingsProfile('custom:1080p:60')).toBe(true);
    for (const raw of [
      'custom:1080p:060',
      'custom:1080p:241',
      'custom:1080p:60:--help',
      'custom:800p:60',
      'custom:1080p:0',
      'custom:1080p:1e2'
    ])
      expect(isNativeCaptureSettingsProfile(raw)).toBe(false);
  });
});
