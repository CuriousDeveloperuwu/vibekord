import type {
  TBenchmarkCodec,
  TBenchmarkMeasurement,
  TBenchmarkSettings
} from '@sharkord/shared';

export const BENCHMARK_CODECS: TBenchmarkCodec[] = [
  'h264',
  'h264-high',
  'vp8',
  'vp9',
  'av1'
];

export const getBenchmarkCodec = (
  mimeType: string,
  fmtp = ''
): TBenchmarkCodec => {
  switch (mimeType.toLowerCase()) {
    case 'video/h264':
      return /(?:^|;)\s*profile-level-id=64[\da-f]{4}(?:;|$)/i.test(fmtp)
        ? 'h264-high'
        : 'h264';
    case 'video/vp8':
      return 'vp8';
    case 'video/vp9':
      return 'vp9';
    case 'video/av1':
      return 'av1';
    default:
      return 'auto';
  }
};

const isRequestedCodec = (codec: RTCRtpCodec, requested: TBenchmarkCodec) => {
  if (getBenchmarkCodec(codec.mimeType, codec.sdpFmtpLine) !== requested)
    return false;
  if (requested === 'h264') {
    // Match the server's constrained-baseline H.264 profile, not Main.
    return /(?:^|;)\s*profile-level-id=42[\da-f]{4}(?:;|$)/i.test(
      codec.sdpFmtpLine ?? ''
    );
  }
  return true;
};

const abortError = () => new DOMException('Benchmark cancelled', 'AbortError');

const bounded = <T>(
  promise: Promise<T>,
  signal: AbortSignal,
  timeoutMs = 12000
): Promise<T> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => finish(() => reject(abortError()));
    const timer = window.setTimeout(
      () => finish(() => reject(new Error('WebRTC benchmark timed out'))),
      timeoutMs
    );
    function finish(callback: () => void) {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      callback();
    }
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => finish(() => resolve(value)),
      (error: unknown) => finish(() => reject(error))
    );
  });

const sleep = (ms: number, signal: AbortSignal) =>
  bounded(
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
    signal,
    ms + 1000
  );

const gatherIce = async (pc: RTCPeerConnection, signal: AbortSignal) => {
  for (let i = 0; i < 80 && pc.iceGatheringState !== 'complete'; i++)
    await sleep(100, signal);
  if (pc.iceGatheringState !== 'complete' || !pc.localDescription)
    throw new Error('Local ICE gathering failed');
  return pc.localDescription;
};

const waitForConnection = async (
  pc: RTCPeerConnection,
  signal: AbortSignal
) => {
  for (let i = 0; i < 100; i++) {
    if (pc.connectionState === 'connected') return;
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed')
      break;
    await sleep(100, signal);
  }
  throw new Error('Local WebRTC connection failed');
};

// Repeatable synthetic motion, fine detail, gradients and text. No private screen is captured.
const createScene = (width: number, height: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const texture = document.createElement('canvas');
  texture.width = 512;
  texture.height = 512;
  const tex = texture.getContext('2d', { alpha: false });
  if (!ctx || !tex) throw new Error('Canvas unavailable');
  const image = tex.createImageData(512, 512);
  let seed = 1234567;
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const x = (i / 4) % 512;
    const y = Math.floor(i / 2048);
    const grain = (seed >>> 26) - 32;
    image.data[i] = 100 + 50 * Math.sin(x / 8) + grain;
    image.data[i + 1] = 120 + 50 * Math.cos(y / 11) + grain;
    image.data[i + 2] = 130 + 40 * Math.sin((x + y) / 15) + grain;
    image.data[i + 3] = 255;
  }
  tex.putImageData(image, 0, 0);
  const pattern = ctx.createPattern(texture, 'repeat');
  const draw = (elapsed: number) => {
    ctx.save();
    ctx.fillStyle = '#18243a';
    ctx.fillRect(0, 0, width, height);
    if (pattern) {
      ctx.translate(
        -((elapsed * width) / 3) % 512,
        -((elapsed * height) / 7) % 512
      );
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width + 512, height + 512);
    }
    ctx.restore();
    ctx.fillStyle = '#e6e9f2';
    ctx.fillRect(
      width * (0.4 + 0.32 * Math.sin(elapsed * 2)),
      height * 0.25,
      width * 0.16,
      height * 0.15
    );
    ctx.fillStyle = '#121c30';
    ctx.fillRect(0, height * 0.82, width, height * 0.18);
    ctx.fillStyle = '#ffffff';
    ctx.font = `${Math.max(14, Math.round(height / 32))}px sans-serif`;
    ctx.fillText(
      'Vibekord • motion / fine detail / text 0123456789',
      width * 0.025,
      height * 0.9
    );
  };
  return { canvas, draw };
};

type TStats = Record<string, unknown> & {
  id: string;
  type: string;
  timestamp: number;
};
const statsRows = (report: RTCStatsReport): TStats[] =>
  Array.from(report.values()) as TStats[];
const number = (row: TStats | undefined, field: string) =>
  typeof row?.[field] === 'number' ? (row[field] as number) : undefined;
const string = (row: TStats | undefined, field: string) =>
  typeof row?.[field] === 'string' ? (row[field] as string) : undefined;
const boolean = (row: TStats | undefined, field: string) =>
  typeof row?.[field] === 'boolean' ? (row[field] as boolean) : undefined;
const videoRow = (rows: TStats[], type: string) =>
  rows.find(
    (row) =>
      row.type === type && (row.kind === 'video' || row.mediaType === 'video')
  );
const delta = (a: TStats | undefined, b: TStats | undefined, field: string) => {
  const start = number(a, field),
    end = number(b, field);
  return start !== undefined && end !== undefined && end >= start
    ? end - start
    : undefined;
};

export const runStreamBenchmark = async (
  settings: TBenchmarkSettings,
  signal: AbortSignal,
  preview: HTMLElement | null
): Promise<TBenchmarkMeasurement> => {
  if (document.visibilityState !== 'visible')
    throw new Error('Keep this window visible during the test');
  if (
    !RTCRtpTransceiver.prototype.setCodecPreferences &&
    settings.codec !== 'auto'
  )
    throw new Error('Codec selection unavailable in this browser');
  const send = new RTCPeerConnection({ iceServers: [] });
  const receive = new RTCPeerConnection({ iceServers: [] });
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.className = 'max-h-32 w-full object-contain rounded bg-black';
  let stream: MediaStream | undefined;
  let timer: number | undefined;
  let hidden = false;
  const onVisibilityChange = () => {
    if (document.visibilityState !== 'visible') hidden = true;
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  try {
    preview?.appendChild(video);
    const { canvas, draw } = createScene(settings.width, settings.height);
    draw(0);
    stream = canvas.captureStream(settings.fps);
    const track = stream.getVideoTracks()[0];
    if (!track) throw new Error('Canvas video capture failed');
    track.contentHint = settings.contentHint;
    const started = performance.now();
    timer = window.setInterval(
      () => draw((performance.now() - started) / 1000),
      1000 / settings.fps
    );
    const tx = send.addTransceiver(track, {
      direction: 'sendonly',
      sendEncodings: [
        { maxBitrate: settings.bitrateKbps * 1000, maxFramerate: settings.fps }
      ]
    });
    if (settings.codec !== 'auto') {
      const available = RTCRtpReceiver.getCapabilities('video')?.codecs ?? [];
      const encodable = RTCRtpSender.getCapabilities('video')?.codecs ?? [];
      const codecs = available.filter((codec) =>
        isRequestedCodec(codec, settings.codec)
      );
      if (
        !codecs.length ||
        !encodable.some((codec) => isRequestedCodec(codec, settings.codec))
      )
        throw new Error(
          'Codec/profile unavailable for local encode and decode'
        );
      tx.setCodecPreferences(codecs);
    }
    receive.ontrack = (event) => {
      video.srcObject = new MediaStream([event.track]);
      void video.play().catch(() => undefined);
    };
    await bounded(send.setLocalDescription(), signal);
    await bounded(
      receive.setRemoteDescription(await gatherIce(send, signal)),
      signal
    );
    // The remote offer creates its own receiver; an independently added
    // recvonly transceiver is not associated with the offered m-line.
    const rx = receive
      .getTransceivers()
      .find(
        (transceiver) =>
          transceiver.mid === tx.mid &&
          transceiver.receiver.track.kind === 'video'
      );
    if (!rx) throw new Error('Negotiated video receiver not found');

    await bounded(receive.setLocalDescription(), signal);
    await bounded(
      send.setRemoteDescription(await gatherIce(receive, signal)),
      signal
    );
    await waitForConnection(send, signal);
    await sleep(3000, signal); // warmup and congestion-control ramp-up
    const snapshot = async () => {
      const [out, incoming] = await bounded(
        Promise.all([tx.sender.getStats(), rx.receiver.getStats()]),
        signal
      );
      const sendRows = statsRows(out),
        receiveRows = statsRows(incoming);
      const outbound = videoRow(sendRows, 'outbound-rtp');
      const inbound = videoRow(receiveRows, 'inbound-rtp');
      return {
        outbound,
        inbound,
        source: videoRow(sendRows, 'media-source'),
        codec: sendRows.find((row) => row.id === outbound?.codecId),
        at: performance.now()
      };
    };
    // Connection state alone does not guarantee that RTP frames have arrived.
    // Begin the measurement only after both active RTP counters are available.
    let first = await snapshot();
    const warmupDeadline = performance.now() + 8000;
    while (
      (number(first.outbound, 'framesEncoded') ?? 0) === 0 ||
      (number(first.inbound, 'framesDecoded') ?? 0) === 0
    ) {
      if (hidden) throw new Error('Window was hidden during the benchmark');
      if (performance.now() >= warmupDeadline) {
        const encoded = number(first.outbound, 'framesEncoded');
        const decoded = number(first.inbound, 'framesDecoded');
        throw new Error(
          `No usable WebRTC frames after warmup (encoded: ${encoded ?? 'unavailable'}, decoded: ${decoded ?? 'unavailable'})`
        );
      }
      await sleep(250, signal);
      first = await snapshot();
    }
    let last = first;
    const intervals: number[] = [];
    const limitationReasons = new Set<string>();
    for (let i = 0; i < 8; i++) {
      await sleep(1000, signal);
      if (hidden)
        throw new Error(
          'Window was hidden during the benchmark; repeat in the foreground'
        );
      const next = await snapshot();
      const interval = (next.at - last.at) / 1000;
      const enc = delta(last.outbound, next.outbound, 'framesEncoded');
      const dec = delta(last.inbound, next.inbound, 'framesDecoded');
      if (enc !== undefined && dec !== undefined)
        intervals.push(Math.min(enc, dec) / interval);
      const reason = string(next.outbound, 'qualityLimitationReason');
      if (reason && reason !== 'none') limitationReasons.add(reason);
      last = next;
    }
    const durationSeconds = (last.at - first.at) / 1000;
    const encoded = delta(first.outbound, last.outbound, 'framesEncoded');
    const decoded = delta(first.inbound, last.inbound, 'framesDecoded');
    if (encoded === undefined || decoded === undefined || !intervals.length)
      throw new Error('Required WebRTC frame statistics unavailable');
    const actualCodec = getBenchmarkCodec(
      string(last.codec, 'mimeType') ?? '',
      string(last.codec, 'sdpFmtpLine')
    );
    if (settings.codec !== 'auto' && actualCodec !== settings.codec)
      throw new Error(
        `Requested codec was not negotiated (actual: ${actualCodec})`
      );
    if (actualCodec === 'auto')
      throw new Error('Negotiated codec could not be verified');
    const bytes = delta(first.outbound, last.outbound, 'bytesSent');
    if (bytes === undefined)
      throw new Error('Required WebRTC bitrate statistics unavailable');
    const encodeTime = delta(first.outbound, last.outbound, 'totalEncodeTime');
    const sourceFrames = delta(first.source, last.source, 'frames');
    const width = number(last.inbound, 'frameWidth') ?? video.videoWidth;
    const height = number(last.inbound, 'frameHeight') ?? video.videoHeight;
    return {
      codec: actualCodec,
      encodedFps: encoded / durationSeconds,
      decodedFps: decoded / durationSeconds,
      lowFps: Math.min(...intervals),
      width,
      height,
      captureFps:
        sourceFrames === undefined ? undefined : sourceFrames / durationSeconds,
      bitrateKbps: (bytes * 8) / durationSeconds / 1000,
      encodeTimeMs:
        encodeTime === undefined || !encoded
          ? undefined
          : (encodeTime * 1000) / encoded,
      encoder: string(last.outbound, 'encoderImplementation'),
      decoder: string(last.inbound, 'decoderImplementation'),
      powerEfficientEncoder: boolean(last.outbound, 'powerEfficientEncoder'),
      powerEfficientDecoder: boolean(last.inbound, 'powerEfficientDecoder'),
      limitationReasons: [...limitationReasons],
      freezeSeconds: delta(first.inbound, last.inbound, 'totalFreezesDuration'),
      durationSeconds
    };
  } finally {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (timer !== undefined) clearInterval(timer);
    video.pause();
    video.srcObject = null;
    video.remove();
    stream?.getTracks().forEach((track) => track.stop());
    send.close();
    receive.close();
  }
};
