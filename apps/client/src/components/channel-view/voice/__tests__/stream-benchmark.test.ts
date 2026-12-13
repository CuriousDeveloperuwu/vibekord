import { describe, expect, test } from 'bun:test';
import {
  readInboundSample,
  summarizePresentation,
  summarizeRtp,
  type TInboundSample
} from '../stream-benchmark';

const sample: TInboundSample = {
  id: 'media',
  timestamp: 1000,
  codec: 'video/H264',
  fmtp: null,
  decoderImplementation: null,
  powerEfficientDecoder: null,
  bytes: 1000,
  framesReceived: 20,
  framesDecoded: 18,
  framesDropped: 1,
  packetsReceived: 10,
  packetsLost: 2,
  keyFramesDecoded: 1,
  freezeCount: null,
  freezeSeconds: null,
  decodeSeconds: 0.1,
  jitterBufferSeconds: 0.2,
  jitterBufferEmitted: 20
};

describe('real stream benchmark statistics', () => {
  test('uses counter deltas and elapsed RTP time, without inventing missing metrics', () => {
    const result = summarizeRtp(sample, {
      ...sample,
      timestamp: 3000,
      bytes: 1001000,
      framesReceived: 140,
      framesDecoded: 134,
      framesDropped: 5,
      packetsReceived: 900,
      packetsLost: 3,
      decodeSeconds: 0.332,
      jitterBufferSeconds: 0.8,
      jitterBufferEmitted: 140
    });
    expect(result.bitrateKbps).toBe(4000);
    expect(result.receiveFps).toBe(60);
    expect(result.decodeFps).toBe(58);
    expect(result.framesDropped).toBe(4);
    expect(result.freezeCount).toBeNull();
    expect(result.freezeMs).toBeNull();
    expect(result.decodeMsPerFrame).toBeCloseTo(2);
    expect(result.jitterBufferMs).toBeCloseTo(5);
  });
  test('rejects a switched RTP stream or reset media counters', () => {
    expect(() =>
      summarizeRtp(sample, { ...sample, id: 'other', timestamp: 2000 })
    ).toThrow();
    expect(() =>
      summarizeRtp(sample, { ...sample, bytes: 0, timestamp: 2000 })
    ).toThrow();
    expect(() =>
      summarizeRtp(sample, { ...sample, codec: 'video/AV1', timestamp: 2000 })
    ).toThrow();
  });
  test('counts visible stalls and does not invent a 1% low when callbacks were missed', () => {
    const gaps = [...Array(99).fill(1000 / 60), 250];
    const stats = summarizePresentation(101, gaps, 2000, 0);
    expect(stats.renderFps).toBe(50.5);
    expect(stats.stallsOver100Ms).toBe(1);
    expect(stats.longestGapMs).toBe(250);
    expect(stats.onePercentLowFps).toBe(4);
    expect(
      summarizePresentation(101, gaps, 2000, 1).onePercentLowFps
    ).toBeNull();
    expect(summarizePresentation(0, [60000], 60000, 0).renderFps).toBe(0);
    expect(
      summarizePresentation(0, [60000], 60000, 0).onePercentLowFps
    ).toBeNull();
  });
  test('filters retransmission streams even when they have more bytes', () => {
    const report = new Map<string, unknown>([
      [
        'media-codec',
        { mimeType: 'video/H264', sdpFmtpLine: 'packetization-mode=1' }
      ],
      ['rtx-codec', { mimeType: 'video/rtx' }],
      [
        'media',
        {
          id: 'media',
          type: 'inbound-rtp',
          kind: 'video',
          codecId: 'media-codec',
          timestamp: 1000,
          bytesReceived: 4000,
          framesDecoded: 60,
          decoderImplementation: 'VaapiVideoDecoder',
          powerEfficientDecoder: false
        }
      ],
      [
        'rtx',
        {
          id: 'rtx',
          type: 'inbound-rtp',
          kind: 'video',
          codecId: 'rtx-codec',
          timestamp: 1000,
          bytesReceived: 9000
        }
      ]
    ]) as unknown as RTCStatsReport;
    const actual = readInboundSample(report, 'video/H264');
    expect(actual.id).toBe('media');
    expect(actual.codec).toBe('video/H264');
    expect(actual.framesDecoded).toBe(60);
    expect(actual.framesReceived).toBeNull();
    expect(actual.decoderImplementation).toBe('VaapiVideoDecoder');
    expect(actual.powerEfficientDecoder).toBe(false);
  });
});
