// Local PCM-only analyzer for explicitly recorded test output. No audio upload.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';

// Reuse the exact fixture and channel classifier from 0066, without installing
// browser globals or changing production Opus negotiation.
const source = await readFile(new URL('./measure.js', import.meta.url), 'utf8');
const scope = {};
runInNewContext(source, scope);
const { makeWav, classify } = scope.vibekordOpusAudit;
const fixtureModes = ['mono', 'mono-1000', 'stereo'];
const modes = [...fixtureModes, 'silence'];
const db = amplitude => 20 * Math.log10(Math.max(1e-6, amplitude));

export function createFixture(mode) {
  if (!fixtureModes.includes(mode)) throw new Error('Invalid fixture mode');
  const bytes = new Uint8Array(makeWav(mode === 'mono-1000' ? 'mono' : mode));
  if (mode === 'mono-1000') {
    // Same amplitude, duration and fade as 0066; change only the mono tone.
    const view = new DataView(bytes.buffer);
    const frames = (bytes.length - 44) / 2;
    for (let i = 0; i < frames; i++) {
      const fade = Math.min(1, i / 480, (frames - 1 - i) / 480);
      view.setInt16(44 + 2 * i, Math.round(8192 * fade * Math.sin(2 * Math.PI * 1000 * i / 48000)), true);
    }
  }
  return bytes;
}

// RIFF chunks may contain metadata and odd-length padding. Accept uncompressed
// PCM16 only; reject other formats instead of interpreting them as samples.
export function readPcm16(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length < 12 || b.toString('ascii', 0, 4) !== 'RIFF' ||
      b.toString('ascii', 8, 12) !== 'WAVE' || b.readUInt32LE(4) + 8 !== b.length)
    throw new Error('Expected complete RIFF/WAVE file');
  let format, data;
  for (let at = 12; at < b.length;) {
    if (at + 8 > b.length) throw new Error('Truncated WAV chunk');
    const name = b.toString('ascii', at, at + 4);
    const size = b.readUInt32LE(at + 4), start = at + 8, end = start + size;
    if (end + (size % 2) > b.length) throw new Error('Truncated WAV data');
    if (name === 'fmt ') {
      if (format || size < 16) throw new Error('Invalid WAV format chunk');
      format = { encoding: b.readUInt16LE(start), channels: b.readUInt16LE(start + 2),
        rate: b.readUInt32LE(start + 4), byteRate: b.readUInt32LE(start + 8),
        align: b.readUInt16LE(start + 12), bits: b.readUInt16LE(start + 14) };
    } else if (name === 'data') {
      if (data) throw new Error('Multiple WAV data chunks');
      data = b.subarray(start, end);
    }
    at = end + (size % 2);
  }
  if (!format || !data || format.encoding !== 1 || format.bits !== 16 ||
      ![1, 2].includes(format.channels) || format.rate < 8000 || format.rate > 192000 ||
      format.align !== 2 * format.channels || format.byteRate !== format.rate * format.align ||
      data.length % format.align !== 0)
    throw new Error('Expected mono/stereo PCM16 WAV at 8–192 kHz');
  return { ...format, frames: data.length / format.align,
    sample: (frame, channel) => data.readInt16LE(frame * format.align + 2 * channel) / 32768 };
}

// Each 250 ms Hann-windowed tone measurement uses coherent-gain compensation.
// Time-domain RMS also detects unrelated audible leakage during a mute phase.
function makeKernel(rate, count) {
  const real = [new Float64Array(count), new Float64Array(count)];
  const imag = [new Float64Array(count), new Float64Array(count)];
  let weight = 0;
  for (let i = 0; i < count; i++) {
    const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (count - 1));
    weight += w;
    for (let k = 0; k < 2; k++) {
      const a = 2 * Math.PI * (k + 1) * 500 * i / rate;
      real[k][i] = w * Math.cos(a);
      imag[k][i] = w * Math.sin(a);
    }
  }
  return { real, imag, weight };
}
function windowMetrics(pcm, start, count, channel, kernel) {
  let power = 0, peak = 0;
  const real = [0, 0], imag = [0, 0];
  for (let i = 0; i < count; i++) {
    const x = pcm.sample(start + i, channel);
    power += x * x;
    peak = Math.max(peak, Math.abs(x));
    for (let k = 0; k < 2; k++) {
      real[k] += x * kernel.real[k][i];
      imag[k] += x * kernel.imag[k][i];
    }
  }
  return { rms: db(Math.sqrt(power / count)), peak: db(peak),
    tones: real.map((r, k) => db(2 * Math.hypot(r, imag[k]) / kernel.weight)) };
}

export function analyzeOutput(bytes, mode) {
  if (!modes.includes(mode)) throw new Error('Invalid measurement mode');
  const pcm = readPcm16(bytes);
  if (pcm.frames > pcm.rate * 120) throw new Error('Use a recording of at most 120 seconds per phase');
  const count = Math.floor(pcm.rate / 4);
  const kernel = makeKernel(pcm.rate, count);
  const windows = [];
  // Trim one second on both sides; record at least five seconds of stable phase.
  for (let at = pcm.rate; at + count <= pcm.frames - pcm.rate; at += count) {
    windows.push(Array.from({ length: pcm.channels }, (_, c) => windowMetrics(pcm, at, count, c, kernel)));
  }
  const metadata = { mode, sampleRate: pcm.rate, channels: pcm.channels,
    durationSeconds: pcm.frames / pcm.rate, windowCount: windows.length };
  if (windows.length < 12 || (mode === 'stereo' && pcm.channels !== 2))
    return { ...metadata, result: 'inconclusive', reason: 'insufficient duration or output channels' };
  const maxRmsDbfs = Math.max(...windows.flat().map(w => w.rms));
  const maxPeakDbfs = Math.max(...windows.flat().map(w => w.peak));
  if (mode === 'silence') return { ...metadata,
    result: maxRmsDbfs <= -55 && maxPeakDbfs <= -40 ? 'pass' : 'fail',
    maxRmsDbfs, maxPeakDbfs };
  const samples = windows.map(([left, right = left]) => [...left.tones, ...right.tones]);
  // The alternate mono fixture proves that a new input actually replaced the old one.
  const result = mode === 'mono-1000'
    ? classify(samples.map(([l500, l1000, r500, r1000]) => [l1000, l500, r1000, r500]), 'mono')
    : classify(samples, mode);
  if (mode === 'mono-1000' && result.levels) {
    const { left500, left1000, right500, right1000 } = result.levels;
    result.levels = { left500: left1000, left1000: left500, right500: right1000, right1000: right500 };
  }
  return { ...metadata, ...result, maxRmsDbfs, maxPeakDbfs,
    // Full-scale clipping is reported separately; a channel pass is not proof
    // of speech quality, absolute gain, latency or an undistorted recording.
    clippingSuspected: maxPeakDbfs >= -0.01 };
}

async function main() {
  const [command, mode, filename, ...extra] = process.argv.slice(2);
  if (!filename || extra.length) throw new Error('Usage: output-audit.mjs fixture mono|mono-1000|stereo FILE.wav OR analyze mono|mono-1000|stereo|silence FILE.wav');
  if (command === 'fixture') {
    await writeFile(filename, createFixture(mode), { flag: 'wx' });
  } else if (command === 'analyze') {
    const result = analyzeOutput(await readFile(filename), mode);
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.result === 'pass' ? 0 : result.result === 'fail' ? 1 : 2;
  } else throw new Error('Unknown command');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 2; });
}
