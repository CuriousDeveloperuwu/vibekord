import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const resourceFields = [
  'cpuPercent', 'gpuPercent', 'ramMiB', 'vramMiB',
  'encodeGpuPercent', 'decodeGpuPercent'
];
const receiverFields = [
  'bitrateKbps', 'receiveFps', 'decodeFps', 'renderFps',
  'onePercentLowFps', 'framesDropped', 'playbackDroppedFrames',
  'freezeMs', 'p99GapMs', 'decodeMsPerFrame', 'jitterBufferMs'
];
const number = (value) => typeof value === 'number' &&
  Number.isFinite(value) && value >= 0;
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;

export const summarize = (values) => {
  const sorted = values.filter(number).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return {
    count: sorted.length,
    median: sorted.length % 2 ? sorted[middle] :
      (sorted[middle - 1] + sorted[middle]) / 2,
    min: sorted[0],
    max: sorted.at(-1)
  };
};

const summarizeFields = (rows, fields) => Object.fromEntries(
  fields.map((field) => [field, summarize(rows.map((row) => row[field]))])
);

const check = (condition, message) => {
  if (!condition) throw new Error(message);
};

export const buildAudit = (benchmark, manifest) => {
  check(benchmark?.version === 1 && Array.isArray(benchmark.runs),
    'Expected a version-1 real stream benchmark export');
  check(manifest?.version === 1 && Array.isArray(manifest.runs),
    'Expected a version-1 audit manifest');
  check(benchmark.runs.length > 0, 'No benchmark runs');
  const environment = manifest.environment;
  for (const field of ['revision', 'serverRevision', 'network', 'sender', 'receiver']) {
    check(nonempty(environment?.[field]), `Missing environment.${field}`);
  }
  const entries = new Map();
  for (const entry of manifest.runs) {
    check(nonempty(entry?.startedAt) && !entries.has(entry.startedAt),
      'Missing or duplicate manifest startedAt');
    entries.set(entry.startedAt, entry);
  }
  const seen = new Set();
  const groups = new Map();
  const runs = [];
  for (const run of benchmark.runs) {
    check(nonempty(run?.startedAt) && !seen.has(run.startedAt),
      'Missing or duplicate benchmark startedAt');
    seen.add(run.startedAt);
    const entry = entries.get(run.startedAt);
    check(entry, `No manifest entry for ${run.startedAt}`);
    check(nonempty(entry.condition) && nonempty(entry.source) && nonempty(entry.layout),
      `Missing controlled conditions for ${run.startedAt}`);
    check(['chromium', 'managed-obs', 'external-obs'].includes(entry.engine) &&
      run.engine === (entry.engine === 'chromium' ? 'chromium' : 'obs'),
      `Engine mismatch for ${run.startedAt}`);
    check(nonempty(run.codec) && [run.targetWidth, run.targetHeight,
      run.targetFps, run.targetBitrateKbps].every((v) => number(v) && v > 0) &&
      typeof run.audio === 'boolean' && Array.isArray(run.resolutions) &&
      run.resolutions.length > 0 && run.resolutions.every(nonempty) &&
      number(run.seconds) && run.seconds >= 57 && number(run.renderFps) &&
      number(run.sampleCount) && run.sampleCount > 0,
      `Incomplete receiver benchmark for ${run.startedAt}`);
    const warnings = [];
    if (!nonempty(run.fmtp)) warnings.push('Codec parameters unavailable; inspect profile before comparison');
    const resources = {};
    for (const side of ['sender', 'receiver']) {
      const samples = entry[side] ?? [];
      check(Array.isArray(samples) && samples.every((sample) => sample &&
        number(sample.seconds) && sample.seconds <= run.seconds + 3 &&
        resourceFields.every((field) => sample[field] == null || number(sample[field]))),
        `Invalid ${side} resource samples for ${run.startedAt}`);
      check(samples.every((sample, i) => i === 0 || sample.seconds > samples[i - 1].seconds),
        `Unordered or duplicate ${side} sample times for ${run.startedAt}`);
      resources[side] = summarizeFields(samples, resourceFields);
      if (samples.length < 50 || samples[0]?.seconds > 3 || samples.at(-1)?.seconds < 55)
        warnings.push(`${side}: incomplete resource sampling window`);
      for (const field of resourceFields.slice(0, 4)) {
        if (!samples.length || resources[side][field]?.count !== samples.length)
          warnings.push(`${side}: missing ${field} samples`);
      }
    }
    const latency = entry.latencyMs ?? [];
    check(Array.isArray(latency) && latency.every(number), 'Invalid latency samples');
    if (latency.length < 10 || !nonempty(entry.latencyMethod))
      warnings.push('Missing or insufficient glass-to-glass latency evidence');
    const metrics = Object.fromEntries(receiverFields.map((field) =>
      [field, number(run[field]) ? run[field] : null]));
    for (const field of ['receiveFps', 'decodeFps', 'framesDropped', 'playbackDroppedFrames']) {
      if (metrics[field] === null) warnings.push(`Receiver: missing ${field}`);
    }
    if (!number(entry.captureFps) || !number(entry.encodeFps))
      warnings.push('Sender capture/encode FPS incomplete');
    if (!nonempty(entry.encoder) || !nonempty(entry.decoder))
      warnings.push('Encoder/decoder implementation not recorded');
    if (!nonempty(entry.latencyMethod)) warnings.push('Latency method not recorded');
    // keep requested controls and actual codec parameters separate; actual resolution
    // is an outcome, so a downscaled stream remains visible in the comparison.
    const key = JSON.stringify([run.channelId, run.remoteId, entry.condition,
      entry.source, entry.layout, run.targetWidth, run.targetHeight,
      run.targetFps, run.targetBitrateKbps, run.codec.toLowerCase(),
      run.fmtp ?? null, run.audio, entry.latencyMethod ?? null]);
    const result = {
      startedAt: run.startedAt, engine: entry.engine, condition: entry.condition,
      source: entry.source, layout: entry.layout, latencyMethod: entry.latencyMethod ?? null,
      notes: entry.notes ?? null,
      target: { width: run.targetWidth, height: run.targetHeight,
        fps: run.targetFps, bitrateKbps: run.targetBitrateKbps, audio: run.audio },
      codec: run.codec, fmtp: run.fmtp ?? null, resolutions: run.resolutions,
      captureFps: number(entry.captureFps) ? entry.captureFps : null,
      encodeFps: number(entry.encodeFps) ? entry.encodeFps : null,
      encoder: entry.encoder ?? null, decoder: entry.decoder ?? null,
      receiver: metrics, resources, latencyMs: summarize(latency), warnings
    };
    runs.push(result);
    const group = groups.get(key) ?? [];
    group.push(result);
    groups.set(key, group);
  }
  check(entries.size === seen.size, 'Manifest contains runs absent from benchmark export');
  const comparisons = [...groups.values()].map((group) => {
    const engines = {};
    for (const engine of ['chromium', 'managed-obs', 'external-obs']) {
      const matching = group.filter((run) => run.engine === engine);
      if (!matching.length) continue;
      engines[engine] = {
        runs: matching.length,
        incompleteRuns: matching.filter((run) => run.warnings.length > 0).length,
        receiver: summarizeFields(matching.map((run) => run.receiver), receiverFields),
        captureFps: summarize(matching.map((run) => run.captureFps)),
        encodeFps: summarize(matching.map((run) => run.encodeFps)),
        latencyMs: summarize(matching.map((run) => run.latencyMs?.median))
      };
    }
    const counts = Object.values(engines);
    return {
      runIds: group.map((run) => run.startedAt),
      engines,
      readyForReview: !!engines.chromium && counts.length >= 2 && counts.every((engine) =>
        engine.runs >= 3 && engine.incompleteRuns === 0)
    };
  });
  return { version: 1, environment, runs, comparisons };
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(process.argv.length === 4,
      'Usage: bun packages/scripts/src/streaming-audit.mjs benchmark.json manifest.json');
    const [benchmark, manifest] = process.argv.slice(2).map((file) =>
      JSON.parse(readFileSync(file, 'utf8')));
    const report = buildAudit(benchmark, manifest);
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
