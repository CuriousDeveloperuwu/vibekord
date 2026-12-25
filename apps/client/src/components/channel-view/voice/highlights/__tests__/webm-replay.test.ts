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
  for (let i = 0; i <= 420; i++) push(replay, cluster(i * 1000, i % 2 === 0));
  expect(replay.seconds).toBeLessThanOrEqual(300);
  expect(replay.seconds).toBeGreaterThan(290);
  const clip = replay.clip(20, 90);
  expect(clip).toBeDefined();
  expect(clip!.durationMs).toBeLessThanOrEqual(60_000);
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
  expect(replay.clip(300, 60)).toBeUndefined();
});

test('snapshot keeps a fixed timeline as the live buffer rolls forward or clears', async () => {
  const replay = createWebmReplay();
  push(replay, init);
  for (let i = 0; i <= 420; i++) push(replay, cluster(i * 1000, i % 2 === 0));
  const snapshot = replay.snapshot();
  expect(snapshot).toBeDefined();
  expect(snapshot!.durationMs).toBeGreaterThan(290_000);
  expect(snapshot!.durationMs).toBeLessThanOrEqual(300_000);
  const range = { startMs: 2000, endMs: 62_000 };
  const selected = snapshot!.resolveRange(range);
  expect(selected).toBeDefined();
  const before = snapshot!.exportClip(selected!, 'Title / 世界');
  expect(before).toBeDefined();
  expect(before!.durationMs).toBeLessThanOrEqual(60_000);
  expect(before!.durationMs).toBeGreaterThan(50_000);
  for (let i = 421; i <= 750; i++) push(replay, cluster(i * 1000, i % 2 === 0));
  replay.clear();
  expect(replay.snapshot()).toBeUndefined();
  const after = snapshot!.exportClip(selected!, 'Title / 世界');
  expect(after!.durationMs).toBe(before!.durationMs);
  expect(new Uint8Array(await after!.blob.arrayBuffer())).toEqual(
    new Uint8Array(await before!.blob.arrayBuffer())
  );
  expect(
    new TextDecoder()
      .decode(await after!.blob.arrayBuffer())
      .includes('Title / 世界')
  ).toBe(true);
});

test('snapshot clamps an oversized export and rejects invalid or out-of-range trims', () => {
  const replay = createWebmReplay();
  push(replay, init);
  for (let i = 0; i <= 160; i++) push(replay, cluster(i * 1000, i % 2 === 0));
  const snapshot = replay.snapshot()!;
  const selected = snapshot.resolveRange({ startMs: 0, endMs: 120_000 });
  expect(selected).toBeDefined();
  expect(selected!.startMs).toBeGreaterThan(59_000);
  expect(selected!.endMs - selected!.startMs).toBeLessThanOrEqual(60_000);
  expect(
    snapshot.exportClip({ startMs: 0, endMs: 120_000 })!.durationMs
  ).toBeLessThanOrEqual(60_000);
  expect(snapshot.resolveRange({ startMs: -1, endMs: 2000 })).toBeUndefined();
  expect(
    snapshot.resolveRange({ startMs: 0, endMs: snapshot.durationMs + 1 })
  ).toBeUndefined();
  expect(snapshot.resolveRange({ startMs: NaN, endMs: 2000 })).toBeUndefined();
  expect(snapshot.resolveRange({ startMs: 2000, endMs: 1999 })).toBeUndefined();
});

test('a clip states the size of its own first frame', async () => {
  const vp8Key = (width: number, height: number) =>
    bytes(
      0x10,
      0,
      0,
      0x9d,
      0x01,
      0x2a,
      width & 255,
      width >> 8,
      height & 255,
      height >> 8
    );
  const video = el(
    [0xe0],
    join(
      el([0xb0], int(480)),
      el([0xba], int(270)),
      el([0x54, 0xb0], int(480)),
      el([0x54, 0xba], int(270)),
      el([0x9a], bytes(2))
    )
  );
  const sizedInit = join(
    el([0x1a, 0x45, 0xdf, 0xa3], bytes()),
    bytes(0x18, 0x53, 0x80, 0x67, 0xff),
    el([0x15, 0x49, 0xa9, 0x66], el([0x2a, 0xd7, 0xb1], int(1_000_000))),
    el(
      [0x16, 0x54, 0xae, 0x6b],
      el([0xae], join(el([0xd7], bytes(1)), el([0x83], bytes(1)), video))
    )
  );
  const sizedCluster = (at: number, width: number, height: number) =>
    join(
      bytes(0x1f, 0x43, 0xb6, 0x75, 0xff),
      el([0xe7], int(at)),
      el([0xa3], join(bytes(0x81, 0, 0, 0x80), vp8Key(width, height)))
    );
  const replay = createWebmReplay();
  push(replay, sizedInit);
  push(replay, sizedCluster(0, 480, 270));
  push(replay, sizedCluster(1000, 1280, 720));
  push(replay, sizedCluster(2000, 1280, 720));
  push(replay, sizedCluster(3000, 1280, 720));

  const hex = async (clip: { blob: Blob } | undefined) =>
    Buffer.from(await clip!.blob.arrayBuffer()).toString('hex');
  // PixelWidth, PixelHeight and the untouched interlacing flag
  const expected = (width: string, height: string) =>
    `e08bb082${width}ba82${height}9a8102`;

  expect(await hex(replay.clip(0, 60))).toContain(expected('01e0', '010e'));
  expect(await hex(replay.clip(0, 1.2))).toContain(expected('0500', '02d0'));
});
