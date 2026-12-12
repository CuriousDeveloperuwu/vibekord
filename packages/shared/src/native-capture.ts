// Fixed development profiles shared by the client and the desktop supervisor.
export const NATIVE_CAPTURE_PROFILES = [
  { id: '720p60', width: 1280, height: 720, fps: 60, bitrate: 4000 },
  { id: '1080p60', width: 1920, height: 1080, fps: 60, bitrate: 8000 },
  { id: '1080p120', width: 1920, height: 1080, fps: 120, bitrate: 16000 },
  { id: '1440p60', width: 2560, height: 1440, fps: 60, bitrate: 16000 },
  { id: '1440p120', width: 2560, height: 1440, fps: 120, bitrate: 25000 },
  { id: '2160p60', width: 3840, height: 2160, fps: 60, bitrate: 35000 }
] as const;

export type TNativeCaptureProfile =
  (typeof NATIVE_CAPTURE_PROFILES)[number]['id'];
export type TNativeCaptureCodec = 'h264' | 'av1';

export const isNativeCaptureProfile = (
  value: unknown
): value is TNativeCaptureProfile =>
  NATIVE_CAPTURE_PROFILES.some(({ id }) => id === value);

export const isNativeCaptureCodec = (
  value: unknown
): value is TNativeCaptureCodec => value === 'h264' || value === 'av1';

// Local encoder configuration bounds, not a server-side bandwidth limit.
export const NATIVE_CAPTURE_MIN_BITRATE = 500;
export const NATIVE_CAPTURE_MAX_BITRATE = 100_000;

export const isNativeCaptureBitrate = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= NATIVE_CAPTURE_MIN_BITRATE &&
  value <= NATIVE_CAPTURE_MAX_BITRATE;
