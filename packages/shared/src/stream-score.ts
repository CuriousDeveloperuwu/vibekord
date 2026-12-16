export type TBenchmarkCodec =
  'auto' | 'vp8' | 'vp9' | 'h264' | 'h264-high' | 'av1';

export type TBenchmarkSettings = {
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  codec: TBenchmarkCodec;
  contentHint: string;
};

export type TBenchmarkMeasurement = {
  codec: TBenchmarkCodec;
  encodedFps: number;
  decodedFps: number;
  lowFps: number;
  width: number;
  height: number;
  captureFps?: number;
  bitrateKbps: number;
  encodeTimeMs?: number;
  encoder?: string;
  decoder?: string;
  powerEfficientEncoder?: boolean;
  powerEfficientDecoder?: boolean;
  limitationReasons: string[];
  freezeSeconds?: number;
  durationSeconds: number;
};

// Initial gaming-content bitrate budgets, NOT measured perceptual quality or codec guarantees.
// Calibrate with representative clips before presenting the score as anything but an estimate.
const BITS_PER_PIXEL_FRAME: Record<TBenchmarkCodec, number> = {
  auto: 0.1,
  vp8: 0.12,
  vp9: 0.075,
  h264: 0.11,
  'h264-high': 0.09,
  av1: 0.06
};

const clamp = (n: number) => Math.max(0, Math.min(1, n));

const estimate = (
  settings: TBenchmarkSettings,
  measurement: Pick<
    TBenchmarkMeasurement,
    'codec' | 'width' | 'height' | 'bitrateKbps' | 'limitationReasons'
  >,
  fps: number,
  stability: number
) => {
  const pixels = settings.width * settings.height;
  // Use requested resolution AND framerate, not the degraded output: dropping frames
  // must never turn a starved bitrate budget into a good score.
  const effectiveKbps = measurement.limitationReasons.includes('bandwidth')
    ? Math.min(settings.bitrateKbps, measurement.bitrateKbps)
    : settings.bitrateKbps;
  const bitsPerPixelFrame = (effectiveKbps * 1000) / (pixels * settings.fps);
  const budget = BITS_PER_PIXEL_FRAME[measurement.codec];
  const image = clamp(bitsPerPixelFrame / budget);
  const resolution = Math.sqrt(
    clamp((measurement.width * measurement.height) / pixels)
  );
  const detail = Math.pow(
    clamp((measurement.width * measurement.height) / (1920 * 1080)),
    0.25
  );
  const delivery = clamp(fps / settings.fps);
  const smoothness = clamp(fps / 60);
  // Weighted geometric mean with hard caps: no high bitrate or resolution can
  // compensate for a slideshow; no high FPS can compensate for a starved image.
  const weighted =
    Math.pow(image, 0.35) *
    Math.pow(resolution * detail, 0.15) *
    Math.pow(delivery * smoothness, 0.3) *
    Math.pow(stability, 0.2);
  const normalized = Math.min(
    weighted,
    Math.sqrt(image),
    Math.sqrt(delivery * smoothness),
    Math.sqrt(stability)
  );
  const score = Math.max(1, Math.round(100 * normalized) / 10);
  const recommendedKbps =
    Math.ceil((pixels * settings.fps * budget) / 1000 / 100) * 100;
  return {
    score,
    bitsPerPixelFrame,
    recommendedKbps,
    image,
    delivery,
    stability,
    resolution
  };
};

export const estimateStreamScore = (
  settings: TBenchmarkSettings,
  measurement: TBenchmarkMeasurement
) =>
  estimate(
    settings,
    measurement,
    Math.min(measurement.encodedFps, measurement.decodedFps),
    Math.min(
      clamp(measurement.lowFps / settings.fps),
      measurement.freezeSeconds === undefined
        ? 1
        : clamp(1 - measurement.freezeSeconds / measurement.durationSeconds)
    )
  );

export const estimateStreamEncodeScore = (
  settings: TBenchmarkSettings,
  fps: number,
  width: number,
  height: number
) =>
  estimate(
    settings,
    {
      codec: settings.codec,
      width,
      height,
      bitrateKbps: settings.bitrateKbps,
      limitationReasons: []
    },
    fps,
    clamp(fps / settings.fps)
  );
