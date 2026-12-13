import type { TBenchmarkResult } from './stream-benchmark';

const median = (values: (number | null)[]) => {
  const valid = values
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);
  if (!valid.length) return null;
  const middle = Math.floor(valid.length / 2);
  return valid.length % 2
    ? valid[middle]
    : (valid[middle - 1] + valid[middle]) / 2;
};
const fmt = (value: number | null, digits = 1) =>
  value === null ? '—' : value.toFixed(digits);
const engineName = (engine: string) =>
  engine === 'obs' ? 'Native OBS' : 'Chromium';
const compareKey = (run: TBenchmarkResult) =>
  JSON.stringify([
    run.channelId,
    run.remoteId,
    run.profile,
    run.targetBitrateKbps,
    run.codec.toLowerCase(),
    run.fmtp,
    run.audio
  ]);

export { compareKey, engineName, fmt, median };
