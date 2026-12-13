import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareStreaming } from './compare.mjs';

// Synthetic evidence only; these values are not Vibekord measurements.
function fixture() {
  const environment = { revision: 'test-revision', serverRevision: 'test-server', network: 'lab', sender: 'sender', receiver: 'receiver' };
  const benchmark = { version: 1, runs: [] };
  const manifest = { version: 1, environment, runs: [] };
  const plan = { version: 1, obsEngine: 'managed-obs', pairs: [] };
  const base = Date.UTC(2026, 0, 1);
  function addRun(engine, index) {
    const obs = engine === 'managed-obs';
    const startedAt = new Date(base + index * 90_000).toISOString();
    benchmark.runs.push({ startedAt, channelId: 1, remoteId: 2,
      engine: obs ? 'obs' : 'chromium', targetWidth: 1920, targetHeight: 1080,
      targetFps: 60, targetBitrateKbps: 8000, audio: false,
      codec: 'video/H264', fmtp: 'profile-level-id=42e01f', resolutions: ['1920x1080'],
      seconds: 60, presentationSeconds: 60, sampleCount: 60, missedCallbacks: 0,
      bitrateKbps: obs ? 7800 : 6500, receiveFps: obs ? 59 : 45,
      decodeFps: obs ? 59 : 44, renderFps: obs ? 58 : 40,
      onePercentLowFps: obs ? 45 : 20, p99GapMs: obs ? 25 : 55,
      framesDropped: obs ? 2 : 30, playbackDroppedFrames: obs ? 3 : 20,
      freezeMs: obs ? 0 : 1000, decodeMsPerFrame: 3, jitterBufferMs: 20 });
    const resources = Array.from({ length: 60 }, (_, seconds) => ({ seconds,
      cpuPercent: obs ? 20 : 35, gpuPercent: 50, ramMiB: 2000, vramMiB: 1000,
      encodeGpuPercent: 30, decodeGpuPercent: 25 }));
    manifest.runs.push({ startedAt, engine, condition: 'moving', source: 'fixture', layout: 'one stream',
      captureFps: 60, encodeFps: obs ? 60 : 46, encoder: 'recorded encoder', decoder: 'recorded decoder',
      latencyMethod: 'paired clock, camera', latencyUncertaintyMs: 10,
      latencyMs: Array.from({ length: 20 }, (_, i) => (obs ? 100 : 150) + i),
      sender: resources, receiver: resources.map((r) => ({ ...r })) });
    return { startedAt };
  }
  for (let i = 0; i < 3; i++) {
    const chromium = addRun('chromium', 2 * i + (i % 2));
    const obs = addRun('managed-obs', 2 * i + (1 - i % 2));
    plan.pairs.push({ id: String(i + 1), chromium, obs });
  }
  return { benchmark, manifest, plan };
}
const report = ({ benchmark, manifest, plan }) => compareStreaming(benchmark, manifest, plan);

test('matches three alternating pairs and preserves signed changes', () => {
  const r = report(fixture());
  assert.equal(r.fullReviewEvidence, true);
  assert.equal(r.comparablePairs, 3);
  assert.deepEqual(r.order, { chromiumFirst: 2, obsFirst: 1 });
  assert.equal(r.metrics.renderFps.obsMinusChromium.median, 18);
  assert.equal(r.metrics.renderFps.obsChangePercent.median, 45);
  assert.equal(r.metrics['sender.cpuPercent'].obsMinusChromium.median, -15);
  assert.equal(r.metrics.latencyP95Ms.obsMinusChromium.median, -50);
  assert.equal(r.latencyPairs[0].direction, 'obs-lower');
});
test('separates resolution loss from equal-quality performance', () => {
  const f = fixture();
  f.benchmark.runs[1].resolutions = ['1280x720', '1920x1080'];
  const r = report(f);
  assert.equal(r.comparablePairs, 3);
  assert.equal(r.equalTargetResolutionPairs, 2);
  assert.equal(r.fullReviewEvidence, false);
});
test('missing GPU fields and callback timing are not zero', () => {
  const f = fixture();
  f.manifest.runs[0].sender = f.manifest.runs[0].sender.map((s) => ({ ...s, gpuPercent: null }));
  f.benchmark.runs[1].missedCallbacks = 2;
  const r = report(f);
  assert.equal(r.metrics['sender.gpuPercent'].pairedSamples, 2);
  assert.equal(r.metrics.onePercentLowFps.pairedSamples, 2);
  assert.equal(r.metrics.p99GapMs.complete, false);
  assert.equal(r.metrics.renderFps.complete, true);
  assert.equal(r.fullReviewEvidence, false);
});
test('zero FPS and zero drops remain actual observations; zero baseline has no relative percent', () => {
  const f = fixture();
  f.benchmark.runs[0].renderFps = 0;
  const r = report(f);
  assert.equal(r.metrics.renderFps.pairedSamples, 3);
  assert.equal(r.metrics.renderFps.chromium.min, 0);
  assert.equal(r.metrics.renderFps.obsChangePercent.count, 2);
  assert.equal(r.metrics.freezeMsPerMinute.obs.median, 0);
});
test('retains explicit failures without pairing their missing metrics', () => {
  const f = fixture();
  const id = f.plan.pairs[1].obs.startedAt;
  f.benchmark.runs = f.benchmark.runs.filter((r) => r.startedAt !== id);
  f.manifest.runs = f.manifest.runs.filter((r) => r.startedAt !== id);
  f.plan.pairs[1].obs = { failure: 'capture failed' };
  const r = report(f);
  assert.equal(r.completedPairs, 2);
  assert.equal(r.comparablePairs, 2);
  assert.equal(r.pairs[1].obs.failure, 'capture failed');
  assert.equal(r.fullReviewEvidence, false);
});
test('rejects mismatched codec parameters and OBS engine', () => {
  const f = fixture();
  f.benchmark.runs[1].fmtp = 'profile-level-id=640028';
  assert.throws(() => report(f), /one matched condition/);
  const g = fixture();
  g.plan.obsEngine = 'external-obs';
  assert.throws(() => report(g), /wrong-engine/);
});
test('rejects reused, unaccounted and nonconsecutive trial IDs', () => {
  const f = fixture();
  f.plan.pairs[1].obs = f.plan.pairs[0].obs;
  assert.throws(() => report(f), /reused/);
  const g = fixture();
  g.plan.pairs.pop();
  assert.throws(() => report(g), /exactly once/);
  const h = fixture();
  [h.plan.pairs[0].obs, h.plan.pairs[2].obs] = [h.plan.pairs[2].obs, h.plan.pairs[0].obs];
  assert.throws(() => report(h), /not consecutive/);
});
test('invalid presentation window excludes the pair without hiding it', () => {
  const f = fixture();
  f.benchmark.runs[0].presentationSeconds = 48;
  const r = report(f);
  assert.equal(r.completedPairs, 3);
  assert.equal(r.comparablePairs, 2);
  assert.equal(r.pairs[0].chromium.validWindow, false);
  assert.equal(r.fullReviewEvidence, false);
});
test('latency uncertainty and missing uncertainty remain explicit', () => {
  const f = fixture();
  f.manifest.runs[0].latencyUncertaintyMs = 60;
  delete f.manifest.runs[2].latencyUncertaintyMs;
  const r = report(f);
  assert.equal(r.latencyPairs[0].direction, 'unresolved');
  assert.equal(r.metrics.latencyMedianMs.pairedSamples, 2);
  assert.equal(r.fullReviewEvidence, false);
});
test('rejects overlapping receiver measurements', () => {
  const f = fixture();
  const id = f.plan.pairs[0].obs.startedAt;
  const changed = new Date(Date.parse(f.plan.pairs[0].chromium.startedAt) + 10_000).toISOString();
  f.plan.pairs[0].obs.startedAt = changed;
  f.benchmark.runs.find((r) => r.startedAt === id).startedAt = changed;
  f.manifest.runs.find((r) => r.startedAt === id).startedAt = changed;
  assert.throws(() => report(f), /Overlapping/);
});
