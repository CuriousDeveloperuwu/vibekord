import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildAudit, summarize } from '../src/streaming-audit.mjs';

const valid = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const text = (value) => typeof value === 'string' && value.trim().length > 0;
const check = (condition, message) => {
  if (!condition) throw new Error(message);
};
const metric = (value) => valid(value) ? value : null;
const percentile = (values, fraction) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
};
const ratePerMinute = (count, seconds) => valid(count) && valid(seconds) && seconds > 0
  ? count * 60 / seconds : null;

// A valid receiver window does not imply good performance. Keep zero FPS,
// drops and stalls as real outcomes, not as missing measurements.
const validWindow = (run) => Number.isInteger(run.sampleCount) &&
  run.sampleCount >= 45 && run.seconds >= 57 && run.seconds <= 63 &&
  valid(run.presentationSeconds) && run.presentationSeconds >= 57 && run.presentationSeconds <= 63 &&
  Math.abs(run.seconds - run.presentationSeconds) <= 3;

function runMetrics(raw, entry, run) {
  const callbacksComplete = raw.missedCallbacks === 0;
  const latency = entry.latencyMs ?? [];
  const uncertainty = entry.latencyUncertaintyMs;
  const hasLatency = latency.length >= 10 && text(entry.latencyMethod) && valid(uncertainty) && uncertainty > 0;
  const result = {
    captureFps: run.captureFps,
    encodeFps: run.encodeFps,
    receiveFps: metric(raw.receiveFps),
    decodeFps: metric(raw.decodeFps),
    renderFps: metric(raw.renderFps),
    renderTargetPercent: raw.renderFps / raw.targetFps * 100,
    bitrateKbps: metric(raw.bitrateKbps),
    onePercentLowFps: callbacksComplete ? metric(raw.onePercentLowFps) : null,
    p99GapMs: callbacksComplete ? metric(raw.p99GapMs) : null,
    decodeMsPerFrame: metric(raw.decodeMsPerFrame),
    jitterBufferMs: metric(raw.jitterBufferMs),
    rtpDroppedFramesPerMinute: ratePerMinute(raw.framesDropped, raw.seconds),
    playbackDroppedFramesPerMinute: ratePerMinute(raw.playbackDroppedFrames, raw.presentationSeconds),
    freezeMsPerMinute: ratePerMinute(raw.freezeMs, raw.seconds),
    latencyMedianMs: hasLatency ? summarize(latency).median : null,
    latencyP95Ms: hasLatency ? percentile(latency, 0.95) : null,
    latencyUncertaintyMs: hasLatency ? uncertainty : null
  };
  for (const side of ['sender', 'receiver']) {
    const samples = entry[side] ?? [];
    const completeWindow = samples.length >= 50 && samples[0].seconds <= 3 &&
      samples.at(-1).seconds >= 55;
    for (const field of ['cpuPercent', 'gpuPercent', 'ramMiB', 'vramMiB', 'encodeGpuPercent', 'decodeGpuPercent']) {
      const summary = run.resources[side][field];
      result[`${side}.${field}`] = completeWindow && summary?.count === samples.length
        ? summary.median : null;
    }
  }
  return result;
}

const fields = [
  'captureFps', 'encodeFps', 'receiveFps', 'decodeFps', 'renderFps', 'renderTargetPercent',
  'bitrateKbps', 'onePercentLowFps', 'p99GapMs', 'decodeMsPerFrame', 'jitterBufferMs',
  'rtpDroppedFramesPerMinute', 'playbackDroppedFramesPerMinute', 'freezeMsPerMinute',
  'latencyMedianMs', 'latencyP95Ms',
  ...['sender', 'receiver'].flatMap((side) =>
    ['cpuPercent', 'gpuPercent', 'ramMiB', 'vramMiB', 'encodeGpuPercent', 'decodeGpuPercent']
      .map((field) => `${side}.${field}`))
];

// summarize() from 0059 deliberately excludes negative resource samples.
// A paired difference can be negative, so summarize signed deltas separately.
function signedSummary(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {
    count: sorted.length,
    median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
    min: sorted[0], max: sorted.at(-1)
  };
}

export function compareStreaming(benchmark, manifest, plan) {
  check(plan?.version === 1 && ['managed-obs', 'external-obs'].includes(plan.obsEngine) &&
    Array.isArray(plan.pairs) && plan.pairs.length > 0, 'Expected a version-1 paired trial plan');
  // Reuse the validation and strict codec/FMTP matching from 0059.
  const audit = buildAudit(benchmark, manifest);
  check(audit.comparisons.length === 1,
    'Use one matched condition, profile, codec/FMTP, channel and latency method per paired report');
  const rawById = new Map(benchmark.runs.map((r) => [r.startedAt, r]));
  const entryById = new Map(manifest.runs.map((r) => [r.startedAt, r]));
  const runById = new Map(audit.runs.map((r) => [r.startedAt, r]));
  const seenRuns = new Set();
  const seenPairs = new Set();
  const warnings = [];
  const readSide = (side, engine) => {
    check(side && typeof side === 'object' && !Array.isArray(side) &&
      (text(side.startedAt) !== text(side.failure)),
      'Each trial side needs exactly one startedAt or failure');
    if (text(side.failure)) return { failure: side.failure };
    const id = side.startedAt;
    const run = runById.get(id);
    check(run && run.engine === engine && !seenRuns.has(id), `Unknown, reused or wrong-engine run: ${id}`);
    seenRuns.add(id);
    const raw = rawById.get(id);
    const entry = entryById.get(id);
    const start = Date.parse(id);
    check(Number.isFinite(start), `Invalid startedAt: ${id}`);
    return {
      startedAt: id,
      endMs: start + Math.max(raw.seconds, valid(raw.presentationSeconds) ? raw.presentationSeconds : 0) * 1000,
      validWindow: validWindow(raw),
      actualResolutions: run.resolutions,
      targetResolutionOnly: run.resolutions.length === 1 &&
        run.resolutions[0] === `${run.target.width}x${run.target.height}`,
      encoder: run.encoder,
      decoder: run.decoder,
      metrics: runMetrics(raw, entry, run),
      warnings: run.warnings
    };
  };
  const pairs = plan.pairs.map((pair) => {
    check(text(pair?.id) && !seenPairs.has(pair.id), 'Missing or duplicate pair id');
    seenPairs.add(pair.id);
    const chromium = readSide(pair.chromium, 'chromium');
    const obs = readSide(pair.obs, plan.obsEngine);
    const completed = !!chromium.startedAt && !!obs.startedAt;
    let order = null;
    if (completed) {
      const c = Date.parse(chromium.startedAt);
      const o = Date.parse(obs.startedAt);
      check(chromium.endMs <= o || obs.endMs <= c, `Overlapping runs in pair ${pair.id}`);
      order = c < o ? 'chromium-first' : 'obs-first';
    }
    const comparable = completed && chromium.validWindow && obs.validWindow;
    const sameTargetResolution = comparable && chromium.targetResolutionOnly && obs.targetResolutionOnly;
    return { id: pair.id, order, completed, comparable, sameTargetResolution, chromium, obs };
  });
  check(seenRuns.size === audit.runs.length, 'Every exported run must appear exactly once in the plan');
  const chronological = pairs.flatMap((pair) => [pair.chromium, pair.obs])
    .filter((run) => run.startedAt).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  check(chronological.every((run, i) => i === 0 || chronological[i - 1].endMs <= Date.parse(run.startedAt)),
    'Trial windows overlap');
  const chronologicalPositions = new Map(chronological.map((run, i) => [run.startedAt, i]));
  for (const pair of pairs.filter((p) => p.completed)) {
    check(Math.abs(chronologicalPositions.get(pair.chromium.startedAt) -
      chronologicalPositions.get(pair.obs.startedAt)) === 1,
      `Pair ${pair.id} is not consecutive; do not pair unrelated runs retrospectively`);
  }
  const comparable = pairs.filter((pair) => pair.comparable);
  const equalResolution = comparable.filter((pair) => pair.sameTargetResolution);
  const chromiumFirst = comparable.filter((pair) => pair.order === 'chromium-first').length;
  const obsFirst = comparable.length - chromiumFirst;
  if (Math.abs(chromiumFirst - obsFirst) > 1 || !chromiumFirst || !obsFirst)
    warnings.push('Unbalanced engine order; temperature, cache and workload drift may bias results');
  if (comparable.length < 3) warnings.push('Fewer than three valid paired runs');
  if (comparable.length !== pairs.length) warnings.push('Failed or invalid trials present; do not hide them');
  if (equalResolution.length !== comparable.length)
    warnings.push('Actual received resolution differs from target; faster/lower-quality output is not an equal-quality win');
  const metrics = Object.fromEntries(fields.map((field) => {
    const values = comparable.map((pair) => ({
      pairId: pair.id, chromium: pair.chromium.metrics[field], obs: pair.obs.metrics[field]
    })).filter((v) => valid(v.chromium) && valid(v.obs));
    const differences = values.map((v) => v.obs - v.chromium);
    return [field, {
      pairedSamples: values.length,
      complete: comparable.length >= 3 && values.length === comparable.length,
      chromium: summarize(values.map((v) => v.chromium)),
      obs: summarize(values.map((v) => v.obs)),
      obsMinusChromium: signedSummary(differences),
      obsChangePercent: signedSummary(values.filter((v) => v.chromium > 0)
        .map((v) => (v.obs - v.chromium) / v.chromium * 100)),
      pairs: values
    }];
  }));
  // Compare measured latency to a conservative combined uncertainty, not just
  // the sign of a few milliseconds. Never infer latency from RTP timing.
  const latencyPairs = comparable.filter((p) => valid(p.chromium.metrics.latencyMedianMs) &&
    valid(p.obs.metrics.latencyMedianMs)).map((p) => {
    const delta = p.obs.metrics.latencyMedianMs - p.chromium.metrics.latencyMedianMs;
    const uncertainty = p.obs.metrics.latencyUncertaintyMs + p.chromium.metrics.latencyUncertaintyMs;
    return { pairId: p.id, obsMinusChromiumMs: delta, combinedUncertaintyMs: uncertainty,
      direction: delta < -uncertainty ? 'obs-lower' : delta > uncertainty ? 'chromium-lower' : 'unresolved' };
  });
  if (latencyPairs.length !== comparable.length) warnings.push('Missing timed latency samples or uncertainty');
  return {
    version: 1, environment: audit.environment, obsEngine: plan.obsEngine,
    target: audit.runs[0].target, codec: audit.runs[0].codec, fmtp: audit.runs[0].fmtp,
    condition: audit.runs[0].condition, source: audit.runs[0].source, layout: audit.runs[0].layout,
    plannedPairs: pairs.length, completedPairs: pairs.filter((p) => p.completed).length,
    comparablePairs: comparable.length, equalTargetResolutionPairs: equalResolution.length,
    order: { chromiumFirst, obsFirst },
    // This is a measurement-coverage flag, not an automatic release or quality verdict.
    fullReviewEvidence: comparable.length >= 3 && comparable.length === pairs.length &&
      equalResolution.length === comparable.length && audit.comparisons[0].readyForReview &&
      !!chromiumFirst && !!obsFirst && Math.abs(chromiumFirst - obsFirst) <= 1 &&
      ['renderFps', 'bitrateKbps', 'rtpDroppedFramesPerMinute', 'playbackDroppedFramesPerMinute',
        'p99GapMs', 'latencyMedianMs', 'latencyP95Ms'].every((f) => metrics[f].complete),
    warnings, metrics, latencyPairs, pairs
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(process.argv.length === 5,
      'Usage: node compare.mjs benchmark.json manifest.json pairs.json');
    const [benchmark, manifest, plan] = process.argv.slice(2)
      .map((file) => JSON.parse(readFileSync(file, 'utf8')));
    console.log(JSON.stringify(compareStreaming(benchmark, manifest, plan), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
