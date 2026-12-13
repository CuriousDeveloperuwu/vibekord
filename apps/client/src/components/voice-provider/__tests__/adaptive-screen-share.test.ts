import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  adaptiveCap,
  createAdaptivePolicy,
  readAdaptiveSample,
  startAdaptiveScreenShare
} from '../adaptive-screen-share';

const sample = (n: number, reason = 'cpu', id = 'video', frames = n * 180) => ({
  id,
  at: n * 3000,
  frames,
  reason
});

test('requires independent CPU intervals and observes the downshift cooldown', () => {
  const p = createAdaptivePolicy();
  assert.equal(p.observe(sample(0)), undefined);
  assert.equal(p.observe(sample(1)), undefined);
  assert.equal(p.observe(sample(1)), undefined);
  assert.equal(p.observe(sample(2)), undefined);
  assert.equal(p.observe(sample(3)), 1);
  p.commit(1, sample(3).at);
  for (let i = 4; i < 8; i++) assert.equal(p.observe(sample(i)), undefined);
  assert.equal(p.observe(sample(8)), 2);
  p.commit(2, sample(8).at);
  for (let i = 9; i < 30; i++) assert.equal(p.observe(sample(i)), undefined);
});

test('recovers slowly and backs off after a failed recovery', () => {
  const p = createAdaptivePolicy();
  p.commit(1, 0);
  for (let i = 1; i < 15; i++)
    assert.equal(p.observe(sample(i, 'none')), undefined);
  assert.equal(p.observe(sample(15, 'none')), 0);
  p.commit(0, 45000);
  for (let i = 16; i < 20; i++) assert.equal(p.observe(sample(i)), undefined);
  assert.equal(p.observe(sample(20)), 1);
  p.commit(1, 60000);
  for (let i = 21; i < 50; i++)
    assert.equal(p.observe(sample(i, 'none')), undefined);
  assert.equal(p.observe(sample(50, 'none')), 0);
});

test('bandwidth, unknown, inactive video and stale or replaced reports are not CPU evidence', () => {
  const p = createAdaptivePolicy();
  for (let i = 0; i < 10; i++)
    assert.equal(p.observe(sample(i, 'bandwidth')), undefined);
  p.observe(sample(10));
  p.observe(sample(11));
  assert.equal(p.observe(sample(12, 'unknown')), undefined);
  p.observe(sample(13));
  assert.equal(p.observe(sample(14, 'cpu', 'new')), undefined);
  assert.equal(p.observe(sample(15, 'cpu', 'new', 14 * 180)), undefined);
  assert.equal(p.observe(sample(20, 'cpu', 'new')), undefined);
  assert.equal(p.observe(undefined), undefined);
});

test('preserves selected caps and distinguishes motion and detail', () => {
  assert.deepEqual(
    [0, 1, 2].map((s) => adaptiveCap(true, 1, s)),
    [1, 1.25, 1.5]
  );
  assert.deepEqual(
    [0, 1, 2].map((s) => adaptiveCap(false, 60, s)),
    [60, 45, 30]
  );
  assert.deepEqual(
    [0, 1, 2].map((s) => adaptiveCap(false, 5, s)),
    [5, 5, 5]
  );
});

const report = (
  n: number,
  reason = 'cpu',
  extra: Record<string, unknown>[] = []
) =>
  new Map([
    ['codec', { mimeType: 'video/H264' }],
    ['rtx', { mimeType: 'video/rtx' }],
    [
      'video',
      {
        id: 'video',
        timestamp: n * 3000,
        framesEncoded: n * 180,
        qualityLimitationReason: reason,
        type: 'outbound-rtp',
        kind: 'video',
        codecId: 'codec'
      }
    ],
    [
      'repair',
      {
        id: 'repair',
        timestamp: n * 3000,
        framesEncoded: n * 180,
        type: 'outbound-rtp',
        kind: 'video',
        codecId: 'rtx'
      }
    ],
    ...extra.map(
      (s, i) => [`extra${i}`, s] as [string, Record<string, unknown>]
    )
  ]) as unknown as RTCStatsReport;

test('filters RTX and refuses ambiguous media reports', () => {
  assert.deepEqual(readAdaptiveSample(report(1)), sample(1));
  assert.equal(
    readAdaptiveSample(
      report(1, 'cpu', [
        {
          id: 'another',
          type: 'outbound-rtp',
          kind: 'video',
          timestamp: 3000,
          framesEncoded: 50
        }
      ])
    ),
    undefined
  );
});

// No real timers, WebRTC or media hardware required.
const fakeClock = async (
  fn: (tick: () => Promise<void>, flush: () => Promise<void>) => Promise<void>
) => {
  const oldSet = globalThis.setTimeout,
    oldClear = globalThis.clearTimeout;
  let id = 0;
  const jobs = new Map<number, () => void>();
  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  globalThis.setTimeout = ((callback: () => void) => {
    jobs.set(++id, callback);
    return id;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((handle: number) =>
    jobs.delete(handle)) as unknown as typeof clearTimeout;
  try {
    await fn(async () => {
      const entry = jobs.entries().next().value;
      if (entry) {
        jobs.delete(entry[0]);
        entry[1]();
      }
      await flush();
    }, flush);
  } finally {
    globalThis.setTimeout = oldSet;
    globalThis.clearTimeout = oldClear;
  }
};

const setup = (hint: string, extra: Record<string, unknown> = {}) => {
  let n = 0;
  let current = true;
  const changes: RTCRtpSendParameters[] = [];
  const errors: unknown[] = [];
  let params = {
    encodings: [{ maxBitrate: 8000000, maxFramerate: 60, ...extra }],
    degradationPreference: 'maintain-framerate'
  } as RTCRtpSendParameters;
  const track = {
    readyState: 'live',
    enabled: true,
    muted: false,
    getSettings: () => ({ width: 1920, height: 1080 })
  } as MediaStreamTrack;
  const sender = {
    track,
    getStats: async () => report(++n),
    getParameters: () => structuredClone(params),
    setParameters: async (p: RTCRtpSendParameters) => {
      params = structuredClone(p);
      changes.push(params);
    }
  };
  const stop = startAdaptiveScreenShare({
    sender: sender as unknown as RTCRtpSender,
    contentHint: hint,
    isCurrent: () => current,
    onChange: () => {},
    onError: (error) => errors.push(error)
  });
  return {
    sender,
    changes,
    errors,
    stop,
    invalidate: () => {
      current = false;
    }
  };
};

test('motion scales only resolution and detail reduces only FPS; bitrate is untouched', async () =>
  fakeClock(async (tick) => {
    const motion = setup('motion');
    for (let i = 0; i < 4; i++) await tick();
    assert.equal(motion.changes.length, 1);
    assert.deepEqual(motion.changes[0]?.encodings, [
      { maxBitrate: 8000000, maxFramerate: 60, scaleResolutionDownBy: 1.25 }
    ]);
    motion.stop();
    const detail = setup('detail');
    for (let i = 0; i < 4; i++) await tick();
    assert.deepEqual(detail.changes[0]?.encodings, [
      { maxBitrate: 8000000, maxFramerate: 45 }
    ]);
    detail.stop();
  }));

test('SVC is not modified and rejected writes disable the controller', async () =>
  fakeClock(async (tick) => {
    const layered = setup('motion', { scalabilityMode: 'L3T3' });
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(layered.changes.length, 0);
    layered.stop();
    const rejected = setup('detail');
    rejected.sender.setParameters = async () => {
      throw new Error('unsupported');
    };
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(rejected.errors.length, 1);
    rejected.stop();
  }));

test('track switch resets evidence; a stopped producer cannot apply a late report', async () =>
  fakeClock(async (tick, flush) => {
    const s = setup('detail');
    for (let i = 0; i < 3; i++) await tick();
    s.sender.track = { ...s.sender.track } as MediaStreamTrack;
    await tick();
    assert.equal(s.changes.length, 0);
    await tick();
    await tick();
    let done!: (report: RTCStatsReport) => void;
    s.sender.getStats = () =>
      new Promise((resolve) => {
        done = resolve;
      });
    await tick();
    s.invalidate();
    s.stop();
    done(report(7));
    await flush();
    assert.equal(s.changes.length, 0);
  }));

test('external parameter changes are never overwritten', async () =>
  fakeClock(async (tick) => {
    const s = setup('detail');
    await tick();
    const params = s.sender.getParameters();
    params.encodings[0]!.maxFramerate = 24;
    await s.sender.setParameters(params);
    for (let i = 0; i < 10; i++) await tick();
    assert.equal(s.changes.length, 1);
    assert.equal(s.sender.getParameters().encodings[0]?.maxFramerate, 24);
    s.stop();
  }));
