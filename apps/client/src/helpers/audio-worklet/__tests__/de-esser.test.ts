import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const sampleRate = 48000;
const url = new URL(
  '../../../audio-worklets/de-esser-processor.js',
  import.meta.url
);
const source = readFileSync(url, 'utf8');

type TProcessor = {
  process: (
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: { reductionDb: number[] }
  ) => boolean;
};

const measure = (frequency: number, strength: number, amplitude = 0.1) => {
  let processor: TProcessor | undefined;
  runInNewContext(source, {
    sampleRate,
    AudioWorkletProcessor: class {},
    registerProcessor: (_: string, Processor: new () => TProcessor) => {
      processor = new Processor();
    }
  });
  if (!processor) throw new Error('Processor was not registered');

  const block = new Float32Array(128);
  const output = new Float32Array(128);
  let inputPower = 0;
  let outputPower = 0;
  for (let frame = 0; frame < 128 * 80; frame += block.length) {
    for (let i = 0; i < block.length; i++) {
      block[i] =
        amplitude *
        Math.sin((2 * Math.PI * frequency * (frame + i)) / sampleRate);
    }
    processor.process([[block]], [[output]], { reductionDb: [strength] });
    if (frame < 128 * 40) continue;
    for (let i = 0; i < block.length; i++) {
      inputPower += block[i]! ** 2;
      outputPower += output[i]! ** 2;
    }
  }
  return 10 * Math.log10(outputPower / inputPower);
};

test('attenuates sustained sibilance according to the requested strength', () => {
  expect(measure(6500, 0)).toBe(0);
  expect(measure(6500, 4)).toBeCloseTo(-4, 1);
  expect(measure(6500, 8)).toBeCloseTo(-8, 1);
});

test('preserves low frequencies and quiet treble', () => {
  expect(measure(300, 12)).toBeCloseTo(0, 2);
  expect(measure(6500, 12, 0.001)).toBeCloseTo(0, 2);
});
