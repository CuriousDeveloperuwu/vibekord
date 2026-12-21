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
export const NATIVE_CAPTURE_RESOLUTIONS = [
  '144p',
  '240p',
  '360p',
  '480p',
  '720p',
  '1080p',
  '1440p',
  '2160p'
] as const;
export type TNativeCaptureResolution =
  (typeof NATIVE_CAPTURE_RESOLUTIONS)[number];
export type TNativeCaptureSettingsProfile =
  `custom:${TNativeCaptureResolution}:${number}`;
export const isNativeCaptureSettingsProfile = (
  value: unknown
): value is TNativeCaptureSettingsProfile => {
  if (typeof value !== 'string') return false;
  const match =
    /^custom:(144p|240p|360p|480p|720p|1080p|1440p|2160p):([1-9]\d{0,2})$/.exec(
      value
    );
  return !!match && Number(match[2]) <= 240;
};
export const NATIVE_SCREEN_CODECS = [
  'auto',
  'video/H264',
  'video/AV1'
] as const;

export const isNativeScreenCodec = (value: string) =>
  NATIVE_SCREEN_CODECS.some((codec) => codec === value);

export const nativeCaptureSettings = (settings: {
  screenResolution: string;
  screenFramerate: number;
  screenCodec: string;
  screenBitrate: number;
}) => {
  const profile = `custom:${settings.screenResolution}:${settings.screenFramerate}`;
  if (
    !isNativeCaptureSettingsProfile(profile) ||
    !isNativeScreenCodec(settings.screenCodec) ||
    !isNativeCaptureBitrate(settings.screenBitrate)
  )
    return null;
  const codec = settings.screenCodec === 'video/AV1' ? 'av1' : 'h264';
  return { profile, codec, bitrate: settings.screenBitrate } as const;
};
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

export const NATIVE_CAPTURE_CANCELLED = 'VIBEKORD_NATIVE_CAPTURE_CANCELLED';

export const isNativeCaptureCancelled = (error: unknown) => {
  if (!(error instanceof Error)) return false;
  const message = error.message;
  return (
    message === NATIVE_CAPTURE_CANCELLED ||
    message.endsWith(`: ${NATIVE_CAPTURE_CANCELLED}`) ||
    message === 'Native OBS capture cancelled' ||
    message.endsWith(': Native OBS capture cancelled')
  );
};
