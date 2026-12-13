import { describe, expect, test } from 'bun:test';
import { defaultRouterOptions } from '../voice-router-options';

describe('voice router codec policy', () => {
  test('preserves the advertised codec order and H264 profiles', () => {
    const codecs = defaultRouterOptions.mediaCodecs ?? [];

    expect(codecs.map((codec) => codec.mimeType)).toEqual([
      'video/VP9',
      'video/VP8',
      'video/H264',
      'video/H264',
      'video/H264',
      'video/H264',
      'video/AV1',
      'audio/opus'
    ]);
    const h264 = codecs.filter((codec) => codec.mimeType === 'video/H264');
    expect(h264.map((codec) => codec.parameters?.['profile-level-id'])).toEqual(
      ['42e01f', '640032', '4d0032', '640c32']
    );
    expect(
      h264.every((codec) => codec.parameters?.['packetization-mode'] === 1)
    ).toBe(true);
  });

  test('retains the stereo-capable Opus baseline for non-microphone sources', () => {
    const opus = defaultRouterOptions.mediaCodecs?.find(
      (codec) => codec.mimeType === 'audio/opus'
    );

    expect(opus).toMatchObject({
      kind: 'audio',
      clockRate: 48000,
      channels: 2,
      parameters: {
        useinbandfec: 1,
        usedtx: 1,
        stereo: 1,
        'sprop-stereo': 1,
        maxplaybackrate: 48000,
        maxaveragebitrate: 128000
      }
    });
  });
});
