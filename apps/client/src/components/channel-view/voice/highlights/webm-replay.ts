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
const TRACK_ENTRY = 0xae;
const TRACK_VIDEO = 0xe0;
const PIXEL_WIDTH = 0xb0;
const PIXEL_HEIGHT = 0xba;
// including the display size, which would otherwise stretch the picture
const SIZE_FIELDS = new Set([PIXEL_WIDTH, PIXEL_HEIGHT, 0x54b0, 0x54ba]);
const MAX_PENDING = 16 * 1024 * 1024;
const MAX_BUFFER = 256 * 1024 * 1024;
export const REPLAY_HISTORY_MS = 300_000;
export const MAX_CLIP_MS = 60_000;

type THeader = { id: number; start: number; data: number; end: number | null };
type TFrameSize = { width: number; height: number };
type TCluster = {
  videoSize?: TFrameSize;
  tick: number;
  lastTick: number;
  key: boolean;
  keyTick?: number;
  bytes: Uint8Array<ArrayBuffer>[];
  size: number;
};
export type TReplayClip = { blob: Blob; durationMs: number };
export type TReplayRange = { startMs: number; endMs: number };
type TStoredCluster = Omit<TCluster, 'bytes'> & { body: Blob };
export type TReplaySnapshot = {
  blob: Blob;
  durationMs: number;
  resolveRange: (range: TReplayRange) => TReplayRange | undefined;
  exportClip: (range: TReplayRange, title?: string) => TReplayClip | undefined;
};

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

// A stream may start small and grow, or adapt later. The recording keeps the
// size of its first frame in the header, so a clip states its own size instead.
const withVideoSize = (
  tracks: Uint8Array<ArrayBuffer>,
  size: TFrameSize | undefined
): Uint8Array<ArrayBuffer> => {
  if (!size) return tracks;
  const root = header(tracks, 0);
  if (!root || root.end === null) return tracks;

  const entries = children(payload(tracks, root)).map((entry) => {
    const data = payload(payload(tracks, root), entry);
    if (entry.id !== TRACK_ENTRY) return element(entry.id, data);

    const fields = children(data).map((field) => {
      const value = payload(data, field);
      if (field.id !== TRACK_VIDEO) return element(field.id, value);

      const kept = children(value)
        .filter(({ id }) => !SIZE_FIELDS.has(id))
        .map(({ id, ...rest }) => element(id, payload(value, { id, ...rest })));

      return element(
        TRACK_VIDEO,
        concat([
          element(PIXEL_WIDTH, unsigned(size.width)),
          element(PIXEL_HEIGHT, unsigned(size.height)),
          ...kept
        ])
      );
    });

    return element(TRACK_ENTRY, concat(fields));
  });

  return element(TRACKS, concat(entries));
};

// Only VP8 keyframes carry the frame size, behind a fixed start code.
const parseVp8Size = (frame: Uint8Array): TFrameSize | undefined => {
  if (
    frame.length < 10 ||
    frame[0]! & 1 ||
    frame[3] !== 0x9d ||
    frame[4] !== 0x01 ||
    frame[5] !== 0x2a
  )
    return;
  const width = (frame[6]! | (frame[7]! << 8)) & 0x3fff;
  const height = (frame[8]! | (frame[9]! << 8)) & 0x3fff;
  return width && height ? { width, height } : undefined;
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
  return {
    track: track.value,
    time,
    key: !!(data[track.length + 2]! & 0x80),
    frame: data.subarray(track.length + 3)
  };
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
  let keyTick: number | undefined;
  let videoSize: TFrameSize | undefined;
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
    if (parsed.track === videoTrack && firstVideoKey === undefined) {
      firstVideoKey = blockGroup
        ? !group.some((f) => f.id === REFERENCE)
        : parsed.key;
      if (firstVideoKey) {
        keyTick = absolute;
        videoSize = parseVp8Size(parsed.frame);
      }
    }
    // Copy only blocks, never stale Position/PrevSize/CRC/seek data.
    bytes.push(data.subarray(field.start, field.end!));
  }
  return {
    tick,
    lastTick,
    key: firstVideoKey === true,
    keyTick,
    videoSize,
    bytes,
    size: data.length
  };
};

const fixedOffset = (value: number) => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(value));
  return bytes;
};

const toStored = ({ bytes, ...cluster }: TCluster): TStoredCluster => ({
  ...cluster,
  body: new Blob(bytes)
});

// the snapshot owns one immutable set of cluster blobs. Preview and exports
// reference these blobs rather than rebuilding the entire five-minute buffer.
const buildWebm = (
  ebml: Uint8Array<ArrayBuffer>,
  recordedTracks: Uint8Array<ArrayBuffer>,
  scale: number,
  videoTrack: number,
  selected: TStoredCluster[],
  title?: string
): TReplayClip => {
  const first = selected[0]!;
  const tracks = withVideoSize(recordedTracks, first.videoSize);
  const durationMs =
    ((selected.at(-1)!.lastTick - first.tick) * scale) / 1_000_000 + 100;
  const infoParts = [
    element(0x2ad7b1, unsigned(scale)),
    element(0x4489, float64((durationMs * 1_000_000) / scale)),
    textElement(0x4d80, 'Vibekord'),
    textElement(0x5741, 'Vibekord')
  ];
  if (title) infoParts.push(textElement(0x7ba9, title));
  const info = element(INFO, concat(infoParts));
  const clusterParts = selected.map((cluster) => {
    const timecode = element(TIME, unsigned(cluster.tick - first.tick));
    const header = concat([
      unsigned(CLUSTER),
      sizeBytes(timecode.length + cluster.body.size),
      timecode
    ]);
    return { header, body: cluster.body };
  });
  // cues before the first cluster allow a single local preview to seek across
  // the full buffer. Fixed-width positions keep the index size independent of offsets.
  const makeCues = (startOffset: number) => {
    let position = startOffset;
    const cues: Uint8Array<ArrayBuffer>[] = [];
    for (let i = 0; i < selected.length; i++) {
      const cluster = selected[i]!;
      const part = clusterParts[i]!;
      if (cluster.key) {
        const cueTime = Math.max(
          0,
          (cluster.keyTick ?? cluster.tick) - first.tick
        );
        cues.push(
          element(
            0xbb,
            concat([
              element(0xb3, unsigned(cueTime)),
              element(
                0xb7,
                concat([
                  element(0xf7, unsigned(videoTrack)),
                  element(0xf1, fixedOffset(position))
                ])
              )
            ])
          )
        );
      }
      position += part.header.length + part.body.size;
    }
    return element(0x1c53bb6b, concat(cues));
  };
  const provisional = makeCues(0);
  const cues = makeCues(info.length + tracks.length + provisional.length);
  const parts: BlobPart[] = [info, tracks, cues];
  let size = info.length + tracks.length + cues.length;
  for (const { header, body } of clusterParts) {
    parts.push(header, body);
    size += header.length + body.size;
  }
  const segmentHeader = concat([unsigned(SEGMENT), sizeBytes(size)]);
  return {
    blob: new Blob([ebml, segmentHeader, ...parts], { type: 'video/webm' }),
    durationMs
  };
};

const createSnapshot = (
  ebml: Uint8Array<ArrayBuffer>,
  tracks: Uint8Array<ArrayBuffer>,
  scale: number,
  videoTrack: number,
  chosen: TStoredCluster[]
): TReplaySnapshot => {
  const first = chosen[0]!;
  const relative = (tick: number) => ((tick - first.tick) * scale) / 1_000_000;
  const start = (cluster: TStoredCluster) => relative(cluster.tick);
  const end = (cluster: TStoredCluster) => relative(cluster.lastTick) + 100;
  const preview = buildWebm(ebml, tracks, scale, videoTrack, chosen);
  const select = ({ startMs, endMs }: TReplayRange) => {
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs < 0 ||
      endMs > preview.durationMs ||
      endMs <= startMs
    )
      return;
    const earliest = Math.max(startMs, endMs - MAX_CLIP_MS);
    const firstIndex = chosen.findIndex(
      (cluster) =>
        cluster.key && start(cluster) >= earliest && end(cluster) <= endMs
    );
    if (firstIndex < 0) return;
    const result: TStoredCluster[] = [];
    for (const cluster of chosen.slice(firstIndex)) {
      if (
        end(cluster) > endMs ||
        end(cluster) - start(chosen[firstIndex]!) > MAX_CLIP_MS
      )
        break;
      result.push(cluster);
    }
    return result.length ? result : undefined;
  };
  return {
    ...preview,
    resolveRange(range) {
      const selected = select(range);
      if (!selected) return;
      return { startMs: start(selected[0]!), endMs: end(selected.at(-1)!) };
    },
    exportClip(range, title) {
      const selected = select(range);
      if (!selected) return;
      return buildWebm(ebml, tracks, scale, videoTrack, selected, title);
    }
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
  let clusters: TStoredCluster[] = [];
  let total = 0;
  const ms = (ticks: number) => (ticks * scale) / 1_000_000;
  // give the final frame/audio packet room.
  const endMs = (cluster: TStoredCluster) => ms(cluster.lastTick) + 100;

  const add = (data: Uint8Array<ArrayBuffer>) => {
    if (videoTrack === undefined)
      throw new Error('Missing WebM track metadata');
    const parsed = parseCluster(data, videoTrack);
    if (!parsed.bytes.length) return;
    // Store immutable blobs as the clusters arrive. Creating an editor
    // snapshot then retains references instead of copying five minutes of
    // encoded payloads again. This also isolates the reusable parser buffer.
    const cluster = toStored(parsed);
    const previous = clusters.at(-1);
    if (previous && cluster.tick < previous.tick)
      throw new Error('Non-monotonic WebM timestamps');
    clusters.push(cluster);
    total += cluster.size;
    while (
      clusters.length &&
      (total > MAX_BUFFER ||
        endMs(cluster) - ms(clusters[0]!.tick) > REPLAY_HISTORY_MS)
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
    snapshot(): TReplaySnapshot | undefined {
      if (!ebml || !tracks || videoTrack === undefined) return;
      const firstIndex = clusters.findIndex((cluster) => cluster.key);
      if (firstIndex < 0) return;
      const chosen = clusters.slice(firstIndex);
      if (!chosen.length) return;
      return createSnapshot(ebml, tracks, scale, videoTrack, chosen);
    },
    clip(endAgo: number, seconds: number): TReplayClip | undefined {
      if (
        !ebml ||
        !tracks ||
        !clusters.length ||
        videoTrack === undefined ||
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
      const chosen: TStoredCluster[] = [];
      for (const cluster of clusters.slice(firstIndex)) {
        if (
          endMs(cluster) > end ||
          endMs(cluster) - ms(first.tick) > MAX_CLIP_MS
        )
          break;
        chosen.push(cluster);
      }
      if (!chosen.length) return;
      return buildWebm(ebml, tracks, scale, videoTrack, chosen);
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
