import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const sampleRate = 48000;
const url = new URL(
  '../../../audio-worklets/noise-gate-processor.js',
  import.meta.url
);
const source = readFileSync(url, 'utf8');

type TGate = {
  process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
  port: {
    onmessage: (event: { data: { type: 'config'; enabled: boolean } }) => void;
  };
};

const setup = () => {
  let gate: TGate | undefined;
  runInNewContext(source, {
    sampleRate,
    AudioWorkletProcessor: class {
      port = {};
    },
    registerProcessor: (_: string, Processor: new () => TGate) => {
      gate = new Processor();
    }
  });

  const run = (ms: number, sample: (frame: number) => number) => {
    if (!gate) throw new Error('Processor was not registered');
    const input = new Float32Array(128);
    const output = new Float32Array(128);
    const result: number[] = [];
    for (
      let frame = 0;
      frame < (ms * sampleRate) / 1000;
      frame += input.length
    ) {
      for (let i = 0; i < input.length; i++) input[i] = sample(frame + i);
      gate.process([[input]], [[output]]);
      result.push(...output);
    }
    return result;
  };

  const enable = (enabled: boolean) =>
    gate?.port.onmessage({ data: { type: 'config', enabled } });
  return { run, enable };
};

const voiced = (frame: number) =>
  0.003 * Math.sin((2 * Math.PI * 230 * frame) / sampleRate);
const background = (frame: number) =>
  0.001 * Math.sin((2 * Math.PI * 7000 * frame) / sampleRate);

test('preserves a quiet voiced onset below the manual threshold and short word gaps', () => {
  const { run } = setup();
  expect(run(300, background).every((sample) => sample === 0)).toBe(true);
  const first = run(65, voiced);
  const delayFrames = Math.round(sampleRate * 0.015);
  expect(first[delayFrames + 40]).toBeCloseTo(voiced(40), 5);

  run(120, () => 0);
  const second = run(65, voiced);
  expect(second[delayFrames + 40]).toBeCloseTo(voiced(40), 5);
  const quiet = run(350, background);
  expect(quiet.slice(-128).every((sample) => sample === 0)).toBe(true);
});

test('bypass sends current input immediately and flushes old buffered speech', () => {
  const { run, enable } = setup();
  run(100, voiced);
  enable(false);
  const bypass = run(20, () => 0.001);
  expect(bypass[0]).toBeCloseTo(0.001, 6);
  enable(true);
  expect(run(20, () => 0).every((sample) => sample === 0)).toBe(true);
});
