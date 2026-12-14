import {
  estimateStreamEncodeScore,
  getResWidthHeight,
  GLOBAL_CODECS,
  GLOBAL_CONTENT_HINTS,
  GLOBAL_RESOLUTIONS,
  STREAM_MAX_FPS,
  type TBenchmarkCodec
} from '@sharkord/shared';
import { z } from 'zod';
import { NATIVE_ENCODER_BACKENDS } from '../../shared/native-encoder';

const benchmarkEngine = z.enum(['chromium', 'obs']);
const benchmarkProfile = z.strictObject({
  engine: benchmarkEngine,
  resolution: z.enum(GLOBAL_RESOLUTIONS),
  fps: z.number().int().min(1).max(STREAM_MAX_FPS),
  bitrate: z.number().int().min(1).max(100_000),
  codec: z.enum(GLOBAL_CODECS),
  contentHint: z.enum(GLOBAL_CONTENT_HINTS)
});
const savedBenchmark = z.strictObject({
  profile: benchmarkProfile,
  backend: z.enum(NATIVE_ENCODER_BACKENDS).optional(),
  deliveredFps: z.number().finite().min(0).max(1000),
  score: z.number().finite().min(1).max(10)
});
const benchmarkHistory = z.array(savedBenchmark).max(12);

type TBenchmarkEngine = z.infer<typeof benchmarkEngine>;
type TDesktopBenchmarkProfile = z.infer<typeof benchmarkProfile>;
type TSavedBenchmark = z.infer<typeof savedBenchmark>;

const benchmarkCodecs: Record<(typeof GLOBAL_CODECS)[number], TBenchmarkCodec> =
  {
    auto: 'auto',
    'video/VP8': 'vp8',
    'video/VP9': 'vp9',
    'video/H264': 'h264',
    'video/H264-high': 'h264-high',
    'video/AV1': 'av1'
  };
const streamCodecs: Record<TBenchmarkCodec, keyof typeof benchmarkCodecs> = {
  auto: 'auto',
  vp8: 'video/VP8',
  vp9: 'video/VP9',
  h264: 'video/H264',
  'h264-high': 'video/H264-high',
  av1: 'video/AV1'
};
const toBenchmarkSettings = (profile: TDesktopBenchmarkProfile) => ({
  ...getResWidthHeight(profile.resolution),
  fps: profile.fps,
  bitrateKbps: profile.bitrate,
  codec: benchmarkCodecs[profile.codec],
  contentHint: profile.contentHint
});

const rankBenchmarks = (results: TSavedBenchmark[]) =>
  [...results].sort(
    (a, b) => b.score - a.score || b.deliveredFps - a.deliveredFps
  );

const scoreBenchmark = (
  profile: TDesktopBenchmarkProfile,
  deliveredFps: number,
  width: number,
  height: number,
  backend?: TSavedBenchmark['backend']
): TSavedBenchmark => {
  const settings = toBenchmarkSettings(profile);
  const { score } = estimateStreamEncodeScore(
    settings,
    deliveredFps,
    width,
    height
  );
  return { profile, backend, deliveredFps, score };
};

const readBenchmarkHistory = (raw: string | null): TSavedBenchmark[] => {
  if (!raw || raw.length > 32_768) return [];
  try {
    const parsed = benchmarkHistory.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
};

const keepBenchmark = (history: TSavedBenchmark[], result: TSavedBenchmark) => {
  const key = JSON.stringify(result.profile);
  return [
    result,
    ...history.filter(
      (previous) =>
        JSON.stringify(previous.profile) !== key ||
        previous.backend !== result.backend
    )
  ].slice(0, 12);
};

export {
  keepBenchmark,
  rankBenchmarks,
  readBenchmarkHistory,
  scoreBenchmark,
  streamCodecs,
  toBenchmarkSettings
};
export type { TBenchmarkEngine, TDesktopBenchmarkProfile, TSavedBenchmark };
