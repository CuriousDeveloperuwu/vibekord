import { classifyVideoAcceleration } from '@/helpers/video-acceleration';
import type { Consumer } from 'mediasoup-client/types';

const WARMUP_MS = 15_000;
const MEASURE_MS = 60_000;
const SAMPLE_MS = 1_000;
const STALL_MS = 100;

type TBenchmarkEngine = 'obs' | 'chromium';
type TBenchmarkConfig = {
  channelId: number;
  remoteId: number;
  engine: TBenchmarkEngine;
  profile: string;
  targetWidth: number;
  targetHeight: number;
  targetFps: number;
  targetBitrateKbps: number;
  audio: boolean;
};

type TInboundSample = {
  id: string;
  timestamp: number;
  codec: string;
  fmtp: string | null;
  decoderImplementation: string | null;
  powerEfficientDecoder: boolean | null;
  bytes: number;
  framesReceived: number | null;
  framesDecoded: number | null;
  framesDropped: number | null;
  packetsReceived: number | null;
  packetsLost: number | null;
  keyFramesDecoded: number | null;
  freezeCount: number | null;
  freezeSeconds: number | null;
  decodeSeconds: number | null;
  jitterBufferSeconds: number | null;
  jitterBufferEmitted: number | null;
};

const asNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const text = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

const readInboundSample = (
  report: RTCStatsReport,
  fallbackCodec: string
): TInboundSample => {
  const candidates: TInboundSample[] = [];
  for (const raw of report.values()) {
    const stat = raw as Record<string, unknown>;
    if (
      stat.type !== 'inbound-rtp' ||
      (stat.kind ?? stat.mediaType) !== 'video'
    )
      continue;
    const codecStat = (
      typeof stat.codecId === 'string' ? report.get(stat.codecId) : undefined
    ) as Record<string, unknown> | undefined;
    const codec = text(codecStat?.mimeType) ?? fallbackCodec;
    if (!codec || /\/(rtx|red|ulpfec|flexfec-03)$/i.test(codec)) continue;
    const bytes = asNumber(stat.bytesReceived);
    const timestamp = asNumber(stat.timestamp);
    if (bytes === null || timestamp === null || typeof stat.id !== 'string')
      continue;
    candidates.push({
      id: stat.id,
      timestamp,
      codec,
      fmtp: text(codecStat?.sdpFmtpLine),
      decoderImplementation: text(stat.decoderImplementation),
      powerEfficientDecoder:
        typeof stat.powerEfficientDecoder === 'boolean'
          ? stat.powerEfficientDecoder
          : null,
      bytes,
      framesReceived: asNumber(stat.framesReceived),
      framesDecoded: asNumber(stat.framesDecoded),
      framesDropped: asNumber(stat.framesDropped),
      packetsReceived: asNumber(stat.packetsReceived),
      packetsLost: asNumber(stat.packetsLost),
      keyFramesDecoded: asNumber(stat.keyFramesDecoded),
      freezeCount: asNumber(stat.freezeCount),
      freezeSeconds: asNumber(stat.totalFreezesDuration),
      decodeSeconds: asNumber(stat.totalDecodeTime),
      jitterBufferSeconds: asNumber(stat.jitterBufferDelay),
      jitterBufferEmitted: asNumber(stat.jitterBufferEmittedCount)
    });
  }
  // The actual primary media report, not its associated retransmission stream.
  const sample = candidates.sort((a, b) => b.bytes - a.bytes)[0];
  if (!sample) throw new Error('No inbound video RTP report yet');
  return sample;
};

const getDecoderEvidence = (sample: TInboundSample) => ({
  implementation: sample.decoderImplementation,
  powerEfficient: sample.powerEfficientDecoder,
  acceleration: classifyVideoAcceleration(
    sample.decoderImplementation,
    sample.powerEfficientDecoder
  )
});

const delta = (first: number | null, last: number | null) =>
  first !== null && last !== null && last >= first ? last - first : null;

const rate = (count: number | null, seconds: number) =>
  count === null ? null : count / seconds;

const summarizeRtp = (first: TInboundSample, last: TInboundSample) => {
  const seconds = (last.timestamp - first.timestamp) / 1000;
  if (
    first.id !== last.id ||
    first.codec.toLowerCase() !== last.codec.toLowerCase() ||
    seconds <= 0 ||
    last.bytes < first.bytes ||
    (first.framesDecoded !== null &&
      last.framesDecoded !== null &&
      last.framesDecoded < first.framesDecoded)
  ) {
    throw new Error(
      'Receiver RTP counters or codec changed during measurement'
    );
  }
  const decoded = delta(first.framesDecoded, last.framesDecoded);
  const decodeSeconds = delta(first.decodeSeconds, last.decodeSeconds);
  const jitterSeconds = delta(
    first.jitterBufferSeconds,
    last.jitterBufferSeconds
  );
  const jitterCount = delta(
    first.jitterBufferEmitted,
    last.jitterBufferEmitted
  );
  const freezeSeconds = delta(first.freezeSeconds, last.freezeSeconds);
  return {
    seconds,
    bitrateKbps: ((last.bytes - first.bytes) * 8) / seconds / 1000,
    receiveFps: rate(delta(first.framesReceived, last.framesReceived), seconds),
    decodeFps: rate(decoded, seconds),
    framesDropped: delta(first.framesDropped, last.framesDropped),
    packetsReceived: delta(first.packetsReceived, last.packetsReceived),
    // The loss counter can decrease with late packets; don't turn that into
    // a fictitious loss measurement.
    packetsLost: delta(first.packetsLost, last.packetsLost),
    keyFramesDecoded: delta(first.keyFramesDecoded, last.keyFramesDecoded),
    freezeCount: delta(first.freezeCount, last.freezeCount),
    freezeMs: freezeSeconds === null ? null : freezeSeconds * 1000,
    decodeMsPerFrame:
      decoded && decodeSeconds !== null
        ? (decodeSeconds * 1000) / decoded
        : null,
    jitterBufferMs:
      jitterCount && jitterSeconds !== null
        ? (jitterSeconds * 1000) / jitterCount
        : null
  };
};

const summarizePresentation = (
  frames: number,
  gaps: number[],
  elapsedMs: number,
  missedCallbacks: number
) => {
  const sorted = [...gaps].sort((a, b) => a - b);
  const tail = sorted.slice(-Math.max(1, Math.ceil(sorted.length * 0.01)));
  const tailMean = tail.length
    ? tail.reduce((sum, gap) => sum + gap, 0) / tail.length
    : null;
  return {
    renderFps: (frames * 1000) / elapsedMs,
    // Observed compositor-callback intervals, not a game FPS benchmark.
    p99GapMs:
      frames > 1 && sorted.length
        ? sorted[Math.ceil(sorted.length * 0.99) - 1]
        : null,
    onePercentLowFps:
      frames > 1 && tailMean && missedCallbacks === 0 ? 1000 / tailMean : null,
    longestGapMs: sorted.at(-1) ?? null,
    stallsOver100Ms: sorted.filter((gap) => gap > STALL_MS).length,
    missedCallbacks
  };
};

type TBenchmarkResult = TBenchmarkConfig &
  ReturnType<typeof summarizeRtp> &
  ReturnType<typeof summarizePresentation> & {
    startedAt: string;
    codec: string;
    fmtp: string | null;
    initialDecoder: ReturnType<typeof getDecoderEvidence>;
    resolutions: string[];
    sampleCount: number;
    presentationSeconds: number;
    playbackDroppedFrames: number | null;
    series: {
      seconds: number;
      bitrateKbps: number;
      decodeFps: number | null;
      receiveFps: number | null;
      decoder: ReturnType<typeof getDecoderEvidence>;
    }[];
  };

type TProgress = { phase: 'warmup' | 'measuring'; secondsLeft: number };

const abortError = () => new DOMException('Benchmark cancelled', 'AbortError');
const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const abort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });

const collectStats = (
  consumer: Consumer,
  signal: AbortSignal
): Promise<RTCStatsReport> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const abort = () => finish(() => reject(abortError()));
    const timer = setTimeout(
      () => finish(() => reject(new Error('Receiver statistics timed out'))),
      3000
    );
    const finish = (callback: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      callback();
    };
    signal.addEventListener('abort', abort, { once: true });
    consumer.getStats().then(
      (report) => finish(() => resolve(report)),
      (error: unknown) => finish(() => reject(error))
    );
  });

type TRunOptions = {
  config: TBenchmarkConfig;
  consumer: Consumer;
  video: HTMLVideoElement;
  isCurrent: () => boolean;
  signal: AbortSignal;
  onProgress: (progress: TProgress) => void;
};

const runStreamBenchmark = async ({
  config,
  consumer,
  video,
  isCurrent,
  signal,
  onProgress
}: TRunOptions): Promise<TBenchmarkResult> => {
  const track = consumer.track;
  const check = () => {
    if (signal.aborted) throw abortError();
    const rect = video.getBoundingClientRect();
    const inViewport =
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.left < window.innerWidth &&
      rect.top < window.innerHeight;
    if (
      !isCurrent() ||
      consumer.closed ||
      track.readyState !== 'live' ||
      !video.isConnected ||
      !(video.srcObject instanceof MediaStream) ||
      !video.srcObject.getVideoTracks().includes(track)
    ) {
      throw new Error('Stream or video element changed; run discarded');
    }
    if (
      document.visibilityState !== 'visible' ||
      !inViewport ||
      (document.fullscreenElement &&
        !document.fullscreenElement.contains(video))
    ) {
      throw new Error('Keep the same stream visible in the foreground');
    }
  };
  if (typeof video.requestVideoFrameCallback !== 'function')
    throw new Error('This browser cannot measure presented video frames');
  const fallbackCodec = consumer.rtpParameters.codecs[0]?.mimeType ?? '';
  const sample = async () =>
    readInboundSample(await collectStats(consumer, signal), fallbackCodec);
  const warmupDeadline = performance.now() + WARMUP_MS;
  while (performance.now() < warmupDeadline) {
    check();
    onProgress({
      phase: 'warmup',
      secondsLeft: Math.ceil((warmupDeadline - performance.now()) / 1000)
    });
    await wait(
      Math.min(SAMPLE_MS, Math.max(0, warmupDeadline - performance.now())),
      signal
    );
  }
  check();
  const first = await sample();
  check();
  const startedAt = new Date().toISOString();
  const start = performance.now();
  const deadline = start + MEASURE_MS;
  const resolutions = new Set<string>();
  const series: TBenchmarkResult['series'] = [];
  const gaps: number[] = [];
  let firstFrame: number | undefined;
  let lastFrame: number | undefined;
  let lastPresentationTime = start;
  let missedCallbacks = 0;
  let counterReset = false;
  let callbackId = 0;
  const firstPlaybackDrops = asNumber(
    video.getVideoPlaybackQuality?.().droppedVideoFrames
  );
  const onFrame: VideoFrameRequestCallback = (now, metadata) => {
    const time = Math.max(
      lastPresentationTime,
      Math.min(now, metadata.presentationTime)
    );
    if (time > lastPresentationTime) gaps.push(time - lastPresentationTime);
    lastPresentationTime = time;
    if (firstFrame === undefined) firstFrame = metadata.presentedFrames;
    if (lastFrame !== undefined) {
      if (metadata.presentedFrames <= lastFrame) counterReset = true;
      else missedCallbacks += metadata.presentedFrames - lastFrame - 1;
    }
    lastFrame = metadata.presentedFrames;
    callbackId = video.requestVideoFrameCallback(onFrame);
  };
  callbackId = video.requestVideoFrameCallback(onFrame);
  let last = first;
  try {
    onProgress({ phase: 'measuring', secondsLeft: 60 });
    for (let tick = 1; tick <= MEASURE_MS / SAMPLE_MS; tick++) {
      await wait(
        Math.max(0, start + tick * SAMPLE_MS - performance.now()),
        signal
      );
      check();
      const next = await sample();
      check();
      if (counterReset) throw new Error('Video presentation counter reset');
      // Browsers may briefly return a cached statistics report. Don't count
      // it as an additional independent measurement or divide by zero.
      if (next.timestamp !== last.timestamp) {
        const stats = summarizeRtp(last, next);
        series.push({
          seconds: (next.timestamp - first.timestamp) / 1000,
          bitrateKbps: stats.bitrateKbps,
          decodeFps: stats.decodeFps,
          receiveFps: stats.receiveFps,
          decoder: getDecoderEvidence(next)
        });
        last = next;
      } else if (next.id !== last.id || next.codec !== last.codec) {
        throw new Error('Receiver RTP report changed');
      }
      if (video.videoWidth && video.videoHeight)
        resolutions.add(`${video.videoWidth}x${video.videoHeight}`);
      onProgress({
        phase: 'measuring',
        secondsLeft: Math.max(
          0,
          Math.ceil((deadline - performance.now()) / 1000)
        )
      });
      if (performance.now() > deadline + 3000)
        throw new Error('Measurement scheduling stalled; run discarded');
    }
    if (last.timestamp - first.timestamp < MEASURE_MS - 3000) {
      throw new Error('Receiver RTP reports were stale; run discarded');
    }
    const end = performance.now();
    const elapsed = end - start;
    if (end > lastPresentationTime) gaps.push(end - lastPresentationTime);
    const presented =
      firstFrame === undefined || lastFrame === undefined
        ? 0
        : lastFrame - firstFrame + 1;
    const lastPlaybackDrops = asNumber(
      video.getVideoPlaybackQuality?.().droppedVideoFrames
    );
    return {
      ...config,
      ...summarizeRtp(first, last),
      ...summarizePresentation(presented, gaps, elapsed, missedCallbacks),
      startedAt,
      codec: first.codec,
      fmtp: first.fmtp,
      initialDecoder: getDecoderEvidence(first),
      resolutions: [...resolutions],
      sampleCount: series.length,
      presentationSeconds: elapsed / 1000,
      playbackDroppedFrames: delta(firstPlaybackDrops, lastPlaybackDrops),
      series
    };
  } finally {
    video.cancelVideoFrameCallback(callbackId);
  }
};

export {
  readInboundSample,
  runStreamBenchmark,
  summarizePresentation,
  summarizeRtp
};
export type {
  TBenchmarkConfig,
  TBenchmarkEngine,
  TBenchmarkResult,
  TInboundSample,
  TProgress
};
