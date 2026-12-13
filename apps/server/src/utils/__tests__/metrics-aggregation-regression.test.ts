import type { TMetricsSample } from '@sharkord/shared';
import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { downsampleSamples } from '../metrics-samples';

const sample = (n: number): TMetricsSample => ({
  timestamp: n * 5000,
  cpu: n,
  memory: n * 10,
  systemCpu: n * 2,
  systemMemoryUsed: n * 100,
  systemMemoryTotal: n * 1000,
  workerCpu: n % 2 === 0 ? null : n,
  workerMemory: null,
  voiceRx: n % 2 === 0 ? 0 : null,
  voiceTx: n * 3,
  onlineUsers: n,
  voiceUsers: n * 2,
  voiceProducers: n * 3,
  voiceConsumers: n * 4,
  eventLoopLag: n === 1 ? 250 : n
});

test('retains all field semantics, zeros and the worst lag', () => {
  const input = [sample(0), sample(1), sample(2)];
  const [result] = downsampleSamples(input, 1);
  assert.deepEqual(result, {
    ...sample(1),
    timestamp: 10000,
    systemMemoryTotal: 2000,
    workerCpu: 1,
    workerMemory: null,
    voiceRx: 0,
    eventLoopLag: 250
  });
});

test('preserves partial last bucket and does not mutate input', () => {
  const input = Array.from({ length: 7 }, (_, i) => sample(i));
  const before = input.map((item) => ({ ...item }));
  const result = downsampleSamples(input, 3);
  assert.equal(result.length, 3);
  assert.deepEqual(result[2], sample(6));
  assert.equal(result[1]?.timestamp, 25000);
  assert.equal(result[1]?.voiceConsumers, 16);
  assert.deepEqual(input, before);
});

test('averages a large bucket without spreading thousands of arguments', () => {
  const input = Array.from({ length: 150_000 }, () => sample(2));
  assert.deepEqual(downsampleSamples(input, 1), [sample(2)]);
});
