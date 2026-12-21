import { expect, test } from 'bun:test';
import { createWebmReplay } from '../webm-replay';

// Deliberately tiny EBML fixtures: one video track, timecode scale of 1ms,
// unknown-sized clusters and SimpleBlocks. No codec or browser dependency.
const bytes = (...values: number[]) => new Uint8Array(values);
const join = (...parts: Uint8Array[]) =>
  new Uint8Array(parts.flatMap((p) => [...p]));
const int = (value: number) =>
  value < 256
    ? bytes(value)
    : value < 65536
      ? bytes(value >> 8, value & 255)
      : bytes(value >> 16, (value >> 8) & 255, value & 255);
const el = (id: number[], data: Uint8Array) =>
  join(bytes(...id, 0x80 | data.length), data);
const init = join(
  el([0x1a, 0x45, 0xdf, 0xa3], bytes()),
  bytes(0x18, 0x53, 0x80, 0x67, 0xff),
  el([0x15, 0x49, 0xa9, 0x66], el([0x2a, 0xd7, 0xb1], int(1_000_000))),
  el(
    [0x16, 0x54, 0xae, 0x6b],
    el([0xae], join(el([0xd7], bytes(1)), el([0x83], bytes(1))))
  )
);
const cluster = (at: number, key: boolean) =>
  join(
    bytes(0x1f, 0x43, 0xb6, 0x75, 0xff),
    el([0xe7], int(at)),
    el([0xa3], bytes(0x81, 0, 0, key ? 0x80 : 0, 0x15))
  );
const push = (
  replay: ReturnType<typeof createWebmReplay>,
  data: Uint8Array
) => {
  // MediaRecorder may cut in the middle of EBML IDs, sizes or frames.
  for (let i = 0; i < data.length; i += 3) replay.append(data.slice(i, i + 3));
};

test('parses split unknown-sized clusters without retaining the entire recording', () => {
  const replay = createWebmReplay();
  push(replay, init);
  for (let i = 0; i <= 250; i++) push(replay, cluster(i * 1000, i % 2 === 0));
  expect(replay.seconds).toBeLessThanOrEqual(180);
  expect(replay.seconds).toBeGreaterThan(170);
  const clip = replay.clip(20, 90);
  expect(clip).toBeDefined();
  expect(clip!.durationMs).toBeLessThanOrEqual(30_000);
  expect(clip!.blob.type).toBe('video/webm');
});

test('never begins at an interframe or accepts an out-of-history selection', () => {
  const replay = createWebmReplay();
  push(replay, init);
  push(replay, cluster(0, false));
  push(replay, cluster(1000, false));
  push(replay, cluster(2000, true));
  expect(replay.clip(0, 30)).toBeUndefined();
  push(replay, cluster(3000, false));
  push(replay, cluster(4000, true));
  expect(replay.clip(0, 30)).toBeDefined();
  expect(replay.clip(180, 30)).toBeUndefined();
});
