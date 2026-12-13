import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const sampleRate = 48000;
const url = new URL(
  '../../../audio-worklets/microphone-gain-processor.js',
  import.meta.url
);
const source = readFileSync(url, 'utf8');

type TGainProcessor = {
  process: (
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: { enabled: number[] }
  ) => boolean;
};

const setup = () => {
  let processor: TGainProcessor | undefined;
  const events: { clipping: boolean }[] = [];
  runInNewContext(source, {
    sampleRate,
    AudioWorkletProcessor: class {
      port = {
        postMessage: (event: { clipping: boolean }) => events.push(event)
      };
    },
    registerProcessor: (_: string, Processor: new () => TGainProcessor) => {
      processor = new Processor();
    }
  });

  const run = (
    level: number,
    rawLevel: number,
    enabled: boolean,
    blocks = 1
  ) => {
    if (!processor) throw new Error('Processor was not registered');
    const signal = new Float32Array(128);
    const raw = new Float32Array(128);
    const output = new Float32Array(128);
    signal.fill(level);
    raw.fill(rawLevel);
    for (let i = 0; i < blocks; i++) {
      processor.process([[signal], [raw]], [[output]], {
        enabled: [Number(enabled)]
      });
    }
    return output[127]!;
  };
  return { events, run };
};

test('boosts sustained quiet signal slowly and holds gain across short pauses', () => {
  const { run } = setup();
  expect(run(0.03, 0.03, true, 30)).toBeCloseTo(0.03, 4);
  expect(run(0.03, 0.03, true, 1500)).toBeCloseTo(0.06, 3);
  run(0, 0, true, 50);
  expect(run(0.03, 0.03, true)).toBeCloseTo(0.06, 3);
  expect(run(0.03, 0.03, false)).toBeCloseTo(0.03, 4);
});

test('quickly reduces loud signals and leaves low-level noise at unity', () => {
  const { run } = setup();
  expect(run(0.001, 0.001, true, 1200)).toBeCloseTo(0.001, 5);
  expect(run(0.8, 0.8, true, 150)).toBeLessThan(0.22);
});

test('reports capture clipping with a hold and never sends the raw diagnostic input', () => {
  const { events, run } = setup();
  expect(run(0, 1, false)).toBe(0);
  expect(events).toEqual([{ clipping: true }]);
  run(0, 0, false, 200);
  expect(events).toHaveLength(1);
  run(0, 0, false, 100);
  expect(events).toEqual([{ clipping: true }, { clipping: false }]);
});
