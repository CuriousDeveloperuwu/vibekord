import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAudit, summarize } from './streaming-audit.mjs';

const fixture = () => {
  const benchmark = { version: 1, runs: [] };
  const manifest = { version: 1, environment: {
    revision: 'test', serverRevision: 'test', network: 'test',
    sender: 'test', receiver: 'test'
  }, runs: [] };
  for (let i = 0; i < 6; i++) {
    const startedAt = `2026-01-01T00:00:0${i}Z`;
    const engine = i % 2 ? 'obs' : 'chromium';
    benchmark.runs.push({ startedAt, engine, channelId: 1, remoteId: 2,
      codec: 'video/H264', fmtp: 'profile-level-id=42e01f', targetWidth: 1920,
      targetHeight: 1080, targetFps: 60, targetBitrateKbps: 8000, audio: false,
      seconds: 60, sampleCount: 60, resolutions: ['1920x1080'], renderFps: 59,
      receiveFps: 60, decodeFps: 60, framesDropped: 0, playbackDroppedFrames: 0 });
    const samples = Array.from({ length: 60 }, (_, seconds) => ({
      seconds, cpuPercent: 15, gpuPercent: 20, ramMiB: 500, vramMiB: 100
    }));
    manifest.runs.push({ startedAt, engine: engine === 'obs' ? 'managed-obs' : engine,
      condition: 'motion', source: 'window', layout: 'single', sender: samples,
      receiver: samples, captureFps: 60, encodeFps: 60, encoder: 'test', decoder: 'test',
      latencyMethod: 'camera', latencyMs: Array(10).fill(50) });
  }
  return { benchmark, manifest };
};

test('missing values are not zeros and median preserves a real zero', () => {
  assert.equal(summarize([null, undefined, NaN, -1]), null);
  assert.deepEqual(summarize([0, 2, null]), { count: 2, median: 1, min: 0, max: 2 });
});

test('groups only matched settings, preserves actual resolution and separates OBS engines', () => {
  const { benchmark, manifest } = fixture();
  benchmark.runs[0].resolutions = ['1280x720'];
  let report = buildAudit(benchmark, manifest);
  assert.equal(report.comparisons.length, 1);
  assert.equal(report.comparisons[0].readyForReview, true);
  assert.deepEqual(report.runs[0].resolutions, ['1280x720']);
  manifest.runs[1].engine = 'external-obs';
  report = buildAudit(benchmark, manifest);
  assert.equal(report.comparisons[0].readyForReview, false);
  assert.equal(report.comparisons[0].engines['external-obs'].runs, 1);
  benchmark.runs[0].fmtp = 'profile-level-id=64001f';
  assert.equal(buildAudit(benchmark, manifest).comparisons.length, 2);
});

test('missing metrics block review without fabricating data', () => {
  const { benchmark, manifest } = fixture();
  delete benchmark.runs[0].framesDropped;
  manifest.runs[0].sender = [];
  manifest.runs[0].latencyMs = [];
  const report = buildAudit(benchmark, manifest);
  assert.equal(report.runs[0].receiver.framesDropped, null);
  assert.equal(report.runs[0].resources.sender.cpuPercent, null);
  assert.equal(report.runs[0].latencyMs, null);
  assert.equal(report.comparisons[0].readyForReview, false);
});

test('rejects duplicate, unmatched, short and mismatched runs', () => {
  const { benchmark, manifest } = fixture();
  manifest.runs.push(manifest.runs[0]);
  assert.throws(() => buildAudit(benchmark, manifest), /duplicate/);
  manifest.runs.pop();
  manifest.runs[0].engine = 'external-obs';
  assert.throws(() => buildAudit(benchmark, manifest), /Engine mismatch/);
  manifest.runs[0].engine = 'chromium';
  benchmark.runs[0].seconds = 10;
  assert.throws(() => buildAudit(benchmark, manifest), /Incomplete receiver/);
  benchmark.runs[0].seconds = 60;
  manifest.runs.pop();
  assert.throws(() => buildAudit(benchmark, manifest), /No manifest entry/);
});
