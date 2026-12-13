import type { TMetricsSample } from '@sharkord/shared';
import {
  downsampleSamples,
  METRICS_MAX_SAMPLES
} from '../src/utils/metrics-samples';

// Synthetic inputs only; no server, DB, media, or user profile is opened.
const input: TMetricsSample[] = Array.from(
  { length: METRICS_MAX_SAMPLES },
  (_, i) => ({
    timestamp: i * 5000,
    cpu: i % 100,
    memory: 150_000_000 + i * 128,
    systemCpu: i % 73,
    systemMemoryUsed: 2_000_000_000 + i * 1024,
    systemMemoryTotal: 16_000_000_000,
    workerCpu: i % 3 === 0 ? null : i % 27,
    workerMemory: i % 3 === 0 ? null : 100_000_000 + i,
    voiceRx: i % 4 === 0 ? null : i * 100,
    voiceTx: i * 200,
    onlineUsers: i % 150,
    voiceUsers: i % 30,
    voiceProducers: i % 45,
    voiceConsumers: i % 90,
    eventLoopLag: i % 173
  })
);
const points = 300;
const iterations = 25;
const rounds = 9;
let checksum = 0;
const run = () => {
  const result = downsampleSamples(input, points);
  checksum += result.length + (result.at(-1)?.eventLoopLag ?? 0);
};

for (let i = 0; i < 30; i++) run();
const elapsed: number[] = [];
for (let round = 0; round < rounds; round++) {
  const start = performance.now();
  for (let i = 0; i < iterations; i++) run();
  elapsed.push((performance.now() - start) / iterations);
}
elapsed.sort((a, b) => a - b);
console.log(
  JSON.stringify(
    {
      samples: input.length,
      maxPoints: points,
      iterations,
      rounds,
      medianMs: elapsed[Math.floor(rounds / 2)],
      minMs: elapsed[0],
      maxMs: elapsed.at(-1),
      checksum
    },
    null,
    2
  )
);
