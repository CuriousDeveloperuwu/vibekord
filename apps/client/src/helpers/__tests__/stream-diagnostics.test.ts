import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  diagnoseReceiver,
  readSenderSample,
  summarizeSenderInterval
} from '../stream-diagnostics';

const report = (rows: Record<string, unknown>[]) =>
  new Map(rows.map((row) => [row.id, row])) as unknown as RTCStatsReport;
const sample = (
  at = 1000,
  frames = 60,
  overrides: Record<string, unknown> = {}
) =>
  readSenderSample(
    report([
      {
        id: 'media',
        type: 'outbound-rtp',
        kind: 'video',
        timestamp: at,
        codecId: 'codec',
        mediaSourceId: 'source',
        transportId: 'transport',
        framesEncoded: frames,
        framesSent: frames,
        bytesSent: frames * 1000,
        totalEncodeTime: frames * 0.002,
        qualityLimitationReason: 'none',
        encoderImplementation: 'VaapiVideoEncoder',
        powerEfficientEncoder: true,
        ...overrides
      },
      { id: 'codec', type: 'codec', mimeType: 'video/H264' },
      {
        id: 'source',
        type: 'media-source',
        kind: 'video',
        timestamp: at,
        frames: (at / 1000) * 60
      },
      { id: 'transport', type: 'transport', selectedCandidatePairId: 'pair' },
      {
        id: 'pair',
        type: 'candidate-pair',
        availableOutgoingBitrate: 8000000,
        currentRoundTripTime: 0.025
      },
      { id: 'repair', type: 'outbound-rtp', kind: 'video', codecId: 'rtx' },
      { id: 'rtx', type: 'codec', mimeType: 'video/rtx' }
    ])
  );
const receiver = {
  targetFps: 60,
  receiveFps: 60,
  decodeFps: 60,
  renderFps: 60,
  packetsLost: 0,
  packetsReceived: 1000,
  decodeMsPerFrame: 2,
  framesDropped: 0,
  playbackDroppedFrames: 0,
  missedCallbacks: 0,
  sampleCount: 60,
  seconds: 60,
  presentationSeconds: 60
};

test('sender interval uses deltas and selected candidate pair; ignores RTX', () => {
  const result = summarizeSenderInterval(sample(), sample(2000, 120))!;
  assert.equal(result.capturedFps, 60);
  assert.equal(result.encodedFps, 60);
  assert.equal(result.sentFps, 60);
  assert.equal(result.encodeMsPerFrame, 2);
  assert.equal(result.bitrateKbps, 480);
  assert.equal(result.availableOutgoingKbps, 8000);
  assert.equal(result.rttMs, 25);
  assert.equal(result.acceleration, 'hardware-reported');
  assert.deepEqual(result.hints, []);
});
test('CPU and pacing hints are separate, not a hardware inference', () => {
  const result = summarizeSenderInterval(
    sample(),
    sample(2000, 90, {
      framesSent: 70,
      qualityLimitationReason: 'cpu',
      encoderImplementation: 'ExternalEncoder'
    })
  )!;
  assert.equal(result.acceleration, 'unknown');
  assert.equal(result.hints.length, 3);
  assert.match(result.hints[0]!, /CPU/);
});
test('bandwidth hint is not inferred from low bitrate or static capture', () => {
  const result = summarizeSenderInterval(
    sample(),
    sample(2000, 60, { qualityLimitationReason: 'bandwidth' })
  )!;
  assert.equal(
    result.hints.some((x) => x.includes('bandwidth')),
    true
  );
  assert.equal(result.encodeMsPerFrame, null);
});
test('unknown stats remain null, including absent source and codec implementation', () => {
  const result = summarizeSenderInterval(
    sample(),
    sample(2000, 120, {
      mediaSourceId: 'missing',
      encoderImplementation: undefined,
      framesSent: undefined,
      totalEncodeTime: undefined,
      transportId: 'missing',
      qualityLimitationReason: undefined
    })
  )!;
  assert.equal(result.capturedFps, null);
  assert.equal(result.sentFps, null);
  assert.equal(result.encodeMsPerFrame, null);
  assert.equal(result.availableOutgoingKbps, null);
  assert.equal(result.limitation, null);
  assert.equal(result.acceleration, 'unknown');
});
test('rejects duplicate timestamps, resets, stale intervals and switched RTP IDs', () => {
  assert.equal(summarizeSenderInterval(sample(), sample()), null);
  assert.equal(summarizeSenderInterval(sample(), sample(2000, 10)), null);
  assert.equal(summarizeSenderInterval(sample(), sample(9000, 500)), null);
  assert.equal(
    summarizeSenderInterval(sample(), sample(2000, 120, { id: 'new' })),
    null
  );
});
test('multiple primary video encodings are not combined', () => {
  assert.equal(
    readSenderSample(
      report([
        { id: 'one', type: 'outbound-rtp', kind: 'video', timestamp: 1000 },
        { id: 'two', type: 'outbound-rtp', kind: 'video', timestamp: 1000 }
      ])
    ),
    null
  );
});
test('receiver distinguishes network, decode and presentation hints', () => {
  const result = diagnoseReceiver({
    ...receiver,
    receiveFps: 40,
    decodeFps: 25,
    renderFps: 10,
    packetsLost: 20,
    framesDropped: 4,
    playbackDroppedFrames: 3,
    missedCallbacks: 2
  });
  assert.equal(result.usable, true);
  assert.equal(result.hints.length, 7);
  assert.ok(result.lossPercent! > 1);
});
test('missing receiver counters are not treated as loss or healthy proof', () => {
  const result = diagnoseReceiver({
    ...receiver,
    receiveFps: null,
    decodeFps: null,
    packetsLost: null
  });
  assert.equal(result.lossPercent, null);
  assert.deepEqual(result.hints, []);
});
test('short or mismatched windows do not produce stage diagnosis', () => {
  assert.equal(
    diagnoseReceiver({ ...receiver, sampleCount: 10 }).usable,
    false
  );
  assert.equal(
    diagnoseReceiver({ ...receiver, presentationSeconds: 54 }).usable,
    false
  );
});
