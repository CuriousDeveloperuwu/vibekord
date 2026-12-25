import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const sampleRate = 48000;

type TProcessor = {
  process: (
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, number[]>
  ) => boolean;
};

const run = (
  name: string,
  parameters: Record<string, number[]>,
  left: (frame: number) => number,
  right: (frame: number) => number
) => {
  const url = new URL(`../../../audio-worklets/${name}.js`, import.meta.url);
  let processor: TProcessor | undefined;
  runInNewContext(readFileSync(url, 'utf8'), {
    sampleRate,
    AudioWorkletProcessor: class {
      port = { postMessage: () => {} };
    },
    registerProcessor: (_: string, Processor: new () => TProcessor) => {
      processor = new Processor();
    }
  });
  if (!processor) throw new Error('Processor was not registered');

  const input = [new Float32Array(128), new Float32Array(128)] as const;
  const output = [new Float32Array(128), new Float32Array(128)] as const;
  const power = [0, 0];
  for (let frame = 0; frame < 128 * 400; frame += 128) {
    for (let i = 0; i < 128; i++) {
      input[0][i] = left(frame + i);
      input[1][i] = right(frame + i);
    }
    processor.process([[...input], [...input]], [[...output]], parameters);
    if (frame < 128 * 300) continue;
    output.forEach((channel, index) => {
      for (const sample of channel) power[index]! += sample ** 2 / 12800;
    });
  }
  return power.map(Math.sqrt) as [number, number];
};

const tone = (amplitude: number, frequency: number) => (frame: number) =>
  amplitude * Math.sin((2 * Math.PI * frequency * frame) / sampleRate);

const processors: [string, Record<string, number[]>][] = [
  ['noise-gate-processor', {}],
  ['de-esser-processor', { reductionDb: [8] }],
  ['microphone-gain-processor', { enabled: [1] }],
  ['microphone-gain-processor', { enabled: [0] }]
];

for (const [name, parameters] of processors) {
  test(`${name} ${JSON.stringify(parameters)} keeps the channels apart and balanced`, () => {
    const [left, right] = run(
      name,
      parameters,
      tone(0.1, 300),
      tone(0.025, 300)
    );
    expect(left).toBeGreaterThan(0.01);
    expect(left / right).toBeCloseTo(4, 2);
  });

  test(`${name} ${JSON.stringify(parameters)} passes a signal on the second channel only`, () => {
    const [left, right] = run(name, parameters, () => 0, tone(0.1, 300));
    expect(left).toBe(0);
    expect(right).toBeGreaterThan(0.01);
  });
}
