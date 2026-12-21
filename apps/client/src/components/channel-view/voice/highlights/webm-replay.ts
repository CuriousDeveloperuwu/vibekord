// MediaRecorder timeslices are NOT independently playable files. Parse the
// WebM stream once and retain complete, timestamped clusters with their init
// data. Export a small new Segment beginning at a video keyframe.
const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const TRACKS = 0x1654ae6b;
const CLUSTER = 0x1f43b675;
const TIME = 0xe7;
const SIMPLE_BLOCK = 0xa3;
const BLOCK_GROUP = 0xa0;
const BLOCK = 0xa1;
const REFERENCE = 0xfb;
const LEVEL_ONE = new Set([
  INFO,
  TRACKS,
  CLUSTER,
  0x114d9b74,
  0x1c53bb6b,
  0x1254c367,
  0x1941a469,
  0x1043a770
]);
const MAX_PENDING = 16 * 1024 * 1024;
const MAX_BUFFER = 160 * 1024 * 1024;
const HISTORY_MS = 180_000;
const MAX_CLIP_MS = 30_000;

type THeader = { id: number; start: number; data: number; end: number | null };
type TCluster = {
  tick: number;
  lastTick: number;
  key: boolean;
  bytes: Uint8Array<ArrayBuffer>[];
  size: number;
};
type TReplayClip = { blob: Blob; durationMs: number };

const concat = (parts: readonly Uint8Array[]) => {
  const result = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
};

const vint = (bytes: Uint8Array, offset: number, asId = false) => {
  if (offset >= bytes.length) return;
  const first = bytes[offset]!;
  if (first === 0) throw new Error('Invalid WebM integer');
  let length = 1;
  let mask = 0x80;
  while (!(first & mask)) {
    mask >>= 1;
    length++;
  }
  if (asId && length > 4) throw new Error('Invalid WebM element ID');
  if (offset + length > bytes.length) return;
  let value = asId ? first : first & (mask - 1);
  let unknown = !asId && value === mask - 1;
  for (let i = 1; i < length; i++) {
    const next = bytes[offset + i]!;
    unknown = unknown && next === 0xff;
    value = value * 256 + next;
  }
  if (!unknown && !Number.isSafeInteger(value))
    throw new Error('WebM element too large');
  return { length, value: unknown ? null : value };
};

const header = (bytes: Uint8Array, start: number): THeader | undefined => {
  const id = vint(bytes, start, true);
  if (!id || id.value === null) return;
  const size = vint(bytes, start + id.length);
  if (!size) return;
  const data = start + id.length + size.length;
  return {
    id: id.value,
    start,
    data,
    end: size.value === null ? null : data + size.value
  };
};

const children = (bytes: Uint8Array) => {
  const result: THeader[] = [];
  for (let at = 0; at < bytes.length;) {
    const item = header(bytes, at);
    if (!item || item.end === null || item.end > bytes.length || item.end <= at)
      throw new Error('Incomplete WebM element');
    result.push(item);
    at = item.end;
  }
  return result;
};

const payload = (bytes: Uint8Array, item: THeader) =>
  bytes.subarray(item.data, item.end ?? bytes.length);
const uint = (bytes: Uint8Array) => {
  if (bytes.length > 8) throw new Error('Invalid WebM timestamp');
  let value = 0;
  for (const byte of bytes) value = value * 256 + byte;
  if (!Number.isSafeInteger(value)) throw new Error('Invalid WebM timestamp');
  return value;
};

const unsigned = (value: number) => {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid WebM timestamp');
  const bytes = [];
  do {
    bytes.unshift(value % 256);
    value = Math.floor(value / 256);
  } while (value > 0);
  return new Uint8Array(bytes);
};

const sizeBytes = (size: number) => {
  for (let length = 1; length <= 7; length++) {
    if (size >= 2 ** (7 * length) - 1) continue;
    const bytes = new Uint8Array(length);
    for (let i = length - 1; i >= 0; i--) {
      bytes[i] = size % 256;
      size = Math.floor(size / 256);
    }
    bytes[0] = bytes[0]! | (1 << (8 - length));
    return bytes;
  }
  throw new Error('WebM element too large');
};

const element = (id: number, bytes: Uint8Array) =>
  concat([unsigned(id), sizeBytes(bytes.length), bytes]);
const textElement = (id: number, value: string) =>
  element(id, new TextEncoder().encode(value));
const float64 = (value: number) => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value);
  return bytes;
};

const parseVideoTrack = (data: Uint8Array) => {
  for (const entry of children(data)) {
    if (entry.id !== 0xae) continue;
    const fields = children(payload(data, entry));
    const number = fields.find((f) => f.id === 0xd7);
    const type = fields.find((f) => f.id === 0x83);
    if (number && type && uint(payload(payload(data, entry), type)) === 1)
      return uint(payload(payload(data, entry), number));
  }
  throw new Error('WebM recording has no video track');
};

const parseBlock = (data: Uint8Array) => {
  const track = vint(data, 0);
  if (!track || track.value === null || data.length < track.length + 3)
    throw new Error('Invalid WebM block');
  const time = new DataView(
    data.buffer,
    data.byteOffset,
    data.byteLength
  ).getInt16(track.length);
  return { track: track.value, time, key: !!(data[track.length + 2]! & 0x80) };
};

const parseCluster = (
  data: Uint8Array<ArrayBuffer>,
  videoTrack: number
): TCluster => {
  const fields = children(data);
  const timestamp = fields.find((f) => f.id === TIME);
  if (!timestamp) throw new Error('Missing WebM timestamp');
  const tick = uint(payload(data, timestamp));
  let lastTick = tick;
  let firstVideoKey: boolean | undefined;
  const bytes: Uint8Array<ArrayBuffer>[] = [];
  for (const field of fields) {
    if (field.id !== SIMPLE_BLOCK && field.id !== BLOCK_GROUP) continue;
    const blockGroup = field.id === BLOCK_GROUP;
    const blockData = payload(data, field);
    const group = blockGroup ? children(blockData) : [];
    const block = group.find((f) => f.id === BLOCK);
    if (blockGroup && !block) throw new Error('Missing WebM block');
    const parsed = parseBlock(block ? payload(blockData, block) : blockData);
    const absolute = tick + parsed.time;
    const durationField = group.find((f) => f.id === 0x9b);
    const duration = durationField
      ? uint(payload(blockData, durationField))
      : 0;
    lastTick = Math.max(lastTick, absolute + duration);
    if (parsed.track === videoTrack && firstVideoKey === undefined)
      firstVideoKey = blockGroup
        ? !group.some((f) => f.id === REFERENCE)
        : parsed.key;
    // Copy only blocks, never stale Position/PrevSize/CRC/seek data.
    bytes.push(data.subarray(field.start, field.end!));
  }
  return {
    tick,
    lastTick,
    key: firstVideoKey === true,
    bytes,
    size: data.length
  };
};

export const createWebmReplay = () => {
  let buffer = new Uint8Array(0);
  let pendingLength = 0;
  let ebml: Uint8Array<ArrayBuffer> | undefined;
  let segment = false;
  let tracks: Uint8Array<ArrayBuffer> | undefined;
  let videoTrack: number | undefined;
  let scale = 1_000_000;
  let clusterScan = 0;
  let clusters: TCluster[] = [];
  let total = 0;
  const ms = (ticks: number) => (ticks * scale) / 1_000_000;
  // Give the final frame/audio packet room; never advertise >30 seconds.
  const endMs = (cluster: TCluster) => ms(cluster.lastTick) + 100;

  const add = (data: Uint8Array) => {
    if (videoTrack === undefined)
      throw new Error('Missing WebM track metadata');
    const cluster = parseCluster(data.slice(), videoTrack);
    if (!cluster.bytes.length) return;
    const previous = clusters.at(-1);
    if (previous && cluster.tick < previous.tick)
      throw new Error('Non-monotonic WebM timestamps');
    clusters.push(cluster);
    total += cluster.size;
    while (
      clusters.length &&
      (total > MAX_BUFFER ||
        endMs(cluster) - ms(clusters[0]!.tick) > HISTORY_MS)
    ) {
      total -= clusters.shift()!.size;
    }
  };

  const parse = () => {
    const pending = buffer.subarray(0, pendingLength);
    let at = 0;
    while (at < pending.length) {
      const item = header(pending, at);
      if (!item) break;
      if (!ebml) {
        if (item.id !== EBML || item.end === null)
          throw new Error('Not a WebM stream');
        if (item.end > pending.length) break;
        ebml = pending.slice(item.start, item.end);
        at = item.end;
        continue;
      }
      if (!segment) {
        if (item.id !== SEGMENT) throw new Error('Missing WebM segment');
        segment = true;
        at = item.data;
        continue;
      }
      let end = item.end;
      if (end === null) {
        if (item.id !== CLUSTER)
          throw new Error('Unsupported unknown-sized WebM element');
        // MediaRecorder may use indefinite clusters. Scan real element
        // boundaries, not byte patterns inside compressed video frames.
        let cursor = item.data + clusterScan;
        while (cursor < pending.length) {
          const child = header(pending, cursor);
          if (!child) break;
          if (LEVEL_ONE.has(child.id)) {
            end = cursor;
            break;
          }
          if (child.end === null)
            throw new Error('Unsupported unknown-sized WebM child');
          if (child.end > pending.length) break;
          cursor = child.end;
          clusterScan = cursor - item.data;
        }
        if (end === null) break;
      }
      if (end > pending.length) break;
      const data = pending.subarray(item.data, end);
      if (item.id === INFO) {
        const field = children(data).find((f) => f.id === 0x2ad7b1);
        if (field) scale = uint(payload(data, field));
        if (scale <= 0 || scale > 1_000_000_000)
          throw new Error('Invalid WebM timescale');
      } else if (item.id === TRACKS) {
        if (tracks) throw new Error('Unexpected WebM track change');
        videoTrack = parseVideoTrack(data);
        tracks = pending.slice(item.start, end);
      } else if (item.id === CLUSTER) add(data);
      at = end;
      clusterScan = 0;
    }
    if (at && at < pendingLength) buffer.copyWithin(0, at, pendingLength);
    pendingLength -= at;
    if (pendingLength > MAX_PENDING)
      throw new Error('Incomplete WebM data exceeded buffer limit');
  };

  return {
    append(chunk: Uint8Array) {
      if (chunk.length > MAX_PENDING)
        throw new Error('WebM chunk exceeded buffer limit');
      const needed = pendingLength + chunk.length;
      if (needed > buffer.length) {
        const grown = new Uint8Array(
          Math.max(needed, Math.min(MAX_PENDING, buffer.length * 2))
        );
        grown.set(buffer.subarray(0, pendingLength));
        buffer = grown;
      }
      buffer.set(chunk, pendingLength);
      pendingLength = needed;
      parse();
    },
    get seconds() {
      const first = clusters.find((c) => c.key);
      const last = clusters.at(-1);
      return first && last
        ? Math.max(0, Math.floor((endMs(last) - ms(first.tick)) / 1000))
        : 0;
    },
    clip(endAgo: number, seconds: number): TReplayClip | undefined {
      if (
        !ebml ||
        !tracks ||
        !clusters.length ||
        !Number.isFinite(endAgo) ||
        !Number.isFinite(seconds)
      )
        return;
      const last = clusters.at(-1)!;
      const end = endMs(last) - Math.max(0, endAgo) * 1000;
      const duration = Math.min(MAX_CLIP_MS, Math.max(1000, seconds * 1000));
      const firstIndex = clusters.findIndex(
        (c) => c.key && ms(c.tick) >= end - duration && endMs(c) <= end
      );
      if (firstIndex < 0) return;
      const first = clusters[firstIndex]!;
      const chosen: TCluster[] = [];
      for (const cluster of clusters.slice(firstIndex)) {
        if (
          endMs(cluster) > end ||
          endMs(cluster) - ms(first.tick) > MAX_CLIP_MS
        )
          break;
        chosen.push(cluster);
      }
      if (!chosen.length) return;
      const durationMs = endMs(chosen.at(-1)!) - ms(first.tick);
      // Build a fresh finite Segment with rebased cluster timecodes and clean
      // Info. Tracks (including Opus CodecPrivate) are the original ones.
      const info = element(
        INFO,
        concat([
          element(0x2ad7b1, unsigned(scale)),
          element(0x4489, float64((durationMs * 1_000_000) / scale)),
          textElement(0x4d80, 'Vibekord'),
          textElement(0x5741, 'Vibekord')
        ])
      );
      const parts = [info, tracks];
      for (const cluster of chosen) {
        const timecode = element(TIME, unsigned(cluster.tick - first.tick));
        const size = cluster.bytes.reduce(
          (sum, part) => sum + part.length,
          timecode.length
        );
        parts.push(unsigned(CLUSTER), sizeBytes(size), timecode);
        for (const block of cluster.bytes) parts.push(block);
      }
      // hand the retained block views to Blob without remux-sized intermediates.
      const segmentHeader = concat([
        unsigned(SEGMENT),
        sizeBytes(parts.reduce((n, p) => n + p.length, 0))
      ]);
      return {
        blob: new Blob([ebml, segmentHeader, ...parts], { type: 'video/webm' }),
        durationMs
      };
    },
    clear() {
      clusters = [];
      buffer = new Uint8Array(0);
      pendingLength = 0;
      total = 0;
      ebml = tracks = undefined;
      segment = false;
      videoTrack = undefined;
      scale = 1_000_000;
      clusterScan = 0;
    }
  };
};
