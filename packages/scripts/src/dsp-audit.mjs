import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { performance } from 'node:perf_hooks';

export const RATE = 48000;
export const BLOCK = 128;
const root = new URL('../../../apps/client/src/audio-worklets/', import.meta.url);
const files = ['de-esser', 'microphone-gain', 'noise-gate'];
const modes = {
  bypass: [0, false, false],
  deEsser: [6, false, false],
  gain: [0, true, false],
  gate: [0, false, true],
  combined: [6, true, true]
};

// Run the production JS processors, not approximations. This host simulates
// mono 128-sample blocks and zero-initialized Web Audio output buffers only.
export function loadProcessor(name) {
  if (!files.includes(name)) throw new Error('Unknown processor');
  const source = readFileSync(new URL(`${name}-processor.js`, root), 'utf8');
  let Processor;
  const events = [];
  runInNewContext(source, {
    sampleRate: RATE,
    AudioWorkletProcessor: class { port = { postMessage: (event) => events.push(event) }; },
    registerProcessor: (_, constructor) => { Processor = constructor; }
  });
  if (!Processor) throw new Error(`Missing processor: ${name}`);
  return { instance: new Processor(), events, sha256: createHash('sha256').update(source).digest('hex') };
}

const power = (x) => x.reduce((sum, value) => sum + value * value, 0);
const rms = (x) => Math.sqrt(power(x) / Math.max(1, x.length));
const ratioDb = (a, b) => a > 0 && b > 0 ? 10 * Math.log10(a / b) : null;
const random = (seed) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32 * 2 - 1;
};

// Speech-like harmonic bursts and sibilants, not natural speech. Local PCM
// input is supported for real speech, with the same leading/trailing silence.
export function makeFixture(speech) {
  const clean = new Float32Array(Math.ceil(((speech?.length ?? RATE * 3) + RATE * 2) / BLOCK) * BLOCK);
  if (speech) {
    if (!speech.length || speech.length > RATE * 30 || speech.some(x => !Number.isFinite(x) || Math.abs(x) > 1))
      throw new Error('Expected finite normalized mono PCM, at most 30 seconds');
    clean.set(speech, RATE);
  } else {
    const rng = random(0x6801);
    for (let i = 0; i < RATE * 3; i++) {
      const t = i / RATE;
      const syllable = Math.floor(t * 4);
      const u = (t * 4) % 1;
      if (u > .74 || syllable === 5 || syllable === 9) continue;
      const envelope = Math.min(1, u / .08, (.74 - u) / .12);
      const f = 130 + syllable * 9;
      const voice = Math.sin(2 * Math.PI * f * t) + .4 * Math.sin(4 * Math.PI * f * t) + .2 * Math.sin(6 * Math.PI * f * t);
      clean[RATE + i] = envelope * (u > .55 ? .012 * rng() : (syllable % 3 === 0 ? .004 : .05) * voice);
    }
  }
  if (rms(clean) < 1e-5) throw new Error('Fixture is silent');
  return clean;
}

export function addNoise(clean, amplitude, kind = 'fan') {
  const rng = random(0x6802);
  return Float32Array.from(clean, (x, i) => {
    const t = i / RATE;
    const noise = kind === 'fan' ? .6 * Math.sin(2 * Math.PI * 120 * t) + .4 * rng() : rng();
    return Math.max(-1, Math.min(1, x + amplitude * noise));
  });
}

export function render(input, mode) {
  if (!Object.hasOwn(modes, mode) || !input.length || input.length % BLOCK) throw new Error('Invalid render configuration');
  const [reduction, gainEnabled, gateEnabled] = modes[mode];
  const [de, gain, gate] = files.map(loadProcessor);
  gate.instance.port.onmessage({ data: { type: 'config', enabled: gateEnabled, thresholdDb: -48, holdMs: 220 } });
  const output = new Float32Array(input.length);
  const timings = [];
  for (let i = 0; i < input.length; i += BLOCK) {
    const raw = input.subarray(i, i + BLOCK);
    const a = new Float32Array(BLOCK), b = new Float32Array(BLOCK), c = new Float32Array(BLOCK);
    const start = performance.now();
    de.instance.process([[raw]], [[a]], { reductionDb: [reduction] });
    gain.instance.process([[a], [raw]], [[b]], { enabled: [Number(gainEnabled)] });
    gate.instance.process([[b]], [[c]]);
    timings.push(performance.now() - start);
    if (c.some(x => !Number.isFinite(x))) throw new Error(`Non-finite output at ${i}`);
    output.set(c, i);
  }
  timings.sort((a, b) => a - b);
  return { output, timing: { p50Ms: timings[Math.ceil(timings.length * .5) - 1], p99Ms: timings[Math.ceil(timings.length * .99) - 1], blockBudgetMs: BLOCK * 1000 / RATE }, hashes: Object.fromEntries(files.map((name, i) => [name, [de, gain, gate][i].sha256])) };
}

// Separate strong non-periodic chirp probe; correlation search avoids assuming
// that the known gate configuration actually produced the expected delay.
export function measureDelay(mode) {
  const probe = new Float32Array(BLOCK * 192);
  for (let i = 4096; i < 16000; i++) {
    const t = (i - 4096) / RATE;
    probe[i] = .12 * Math.sin(2 * Math.PI * (210 * t + 1800 * t * t));
  }
  const { output } = render(probe, mode);
  let best = -Infinity, lag = 0;
  const score = (d) => {
    let xy = 0, xx = 0, yy = 0;
    for (let i = 6144; i < 14000; i += 4) {
      const x = probe[i], y = output[i + d];
      xy += x * y; xx += x * x; yy += y * y;
    }
    return yy > 0 ? xy / Math.sqrt(xx * yy) : -1;
  };
  for (let d = 0; d <= 1920; d += 4) { const s = score(d); if (s > best) { best = s; lag = d; } }
  const coarse = lag;
  for (let d = Math.max(0, coarse - 3); d <= Math.min(1920, coarse + 3); d++) { const s = score(d); if (s > best) { best = s; lag = d; } }
  if (best < .8 || lag === 1920) throw new Error(`Ambiguous delay for ${mode}: ${best}`);
  return { frames: lag, ms: lag * 1000 / RATE, correlation: best };
}

// Scale-invariant SDR proxy over active reference blocks. Exact match and
// silence have no finite dB result; distinguish them instead of inventing 0.
export function compare(clean, input, output, delayFrames) {
  if (clean.length !== input.length || clean.length !== output.length || !Number.isInteger(delayFrames) || delayFrames < 0 || delayFrames >= clean.length) throw new Error('Invalid alignment');
  let xx = 0, xy = 0, yy = 0, error = 0, inputError = 0, peak = 0, clips = 0;
  let active = 0;
  const limit = clean.length - delayFrames;
  for (let start = 0; start + BLOCK <= limit; start += BLOCK) {
    if (rms(clean.subarray(start, start + BLOCK)) < .0005) continue;
    for (let i = start; i < start + BLOCK; i++) {
      const x = clean[i], y = output[i + delayFrames];
      xx += x*x; xy += x*y; yy += y*y; error += (x-y)**2; inputError += (x-input[i])**2; active++;
    }
  }
  for (const y of output) { if (!Number.isFinite(y)) throw new Error('Non-finite output'); peak = Math.max(peak, Math.abs(y)); if (Math.abs(y) >= 1) clips++; }
  const projected = xx > 0 ? xy*xy/xx : 0;
  const residual = Math.max(0, yy-projected);
  const silenceStart = clean.length - RATE * .3;
  const inPause = input.subarray(silenceStart, limit), outPause = output.subarray(silenceStart + delayFrames);
  return { activeSamples: active, inputSnrDb: ratioDb(xx, inputError), outputReferenceSnrDb: ratioDb(xx, error), scaleInvariantSdrDb: residual > yy * 1e-12 ? ratioDb(projected, residual) : null, referenceMatch: error === 0, activeLevelChangeDb: ratioDb(yy, xx), inputPauseRms: rms(inPause), outputPauseRms: rms(outPause), outputPeak: peak, clippedSamples: clips };
}

export function readPcm(path) {
  const size = statSync(path).size;
  if (!size || size % 4 || size > RATE * 30 * 4) throw new Error('Expected nonempty raw f32le mono PCM, at most 30 seconds (48 kHz)');
  const bytes = readFileSync(path);
  return Float32Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readFloatLE(i * 4));
}

function writeWav(path, samples) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(buf.length - 8, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i*2));
  writeFileSync(path, buf, { flag: 'wx' });
}

function main(args) {
  const opts = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!['--pcm', '--listen-dir'].includes(args[i]) || !args[i+1] || Object.hasOwn(opts, args[i])) throw new Error('Usage: dsp-audit.mjs [--pcm clean.f32le] [--listen-dir new-directory]');
    opts[args[i]] = args[i+1];
  }
  const clean = makeFixture(opts['--pcm'] ? readPcm(opts['--pcm']) : undefined);
  const dir = opts['--listen-dir'];
  if (dir) { mkdirSync(dir); writeWav(join(dir, 'reference.wav'), clean); }
  const cases = { clean, quietFan: addNoise(clean, .002), loudFan: addNoise(clean, .025), broadband: addNoise(clean, .02, 'white') };
  const results = [];
  const delays = Object.fromEntries(Object.keys(modes).map(mode => [mode, measureDelay(mode)]));
  let hashes;
  for (const [condition, input] of Object.entries(cases)) {
    for (const mode of Object.keys(modes)) {
      const { output, timing, hashes: currentHashes } = render(input, mode);
      hashes = currentHashes;
      const delay = delays[mode];
      results.push({ condition, mode, delay, timing, ...compare(clean, input, output, delay.frames) });
      if (dir) writeWav(join(dir, `${condition}-${mode}.wav`), output);
    }
  }
  console.log(JSON.stringify({ version: 1, runtime: process.version, platform: process.platform, arch: process.arch, sampleRate: RATE, blockFrames: BLOCK, fixture: opts['--pcm'] ? 'local-pcm' : 'synthetic-speech-like', fixtureSha256: createHash('sha256').update(Buffer.from(clean.buffer)).digest('hex'), processors: hashes, results }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
