import type { TDeviceSettings } from '@/types';

// the desktop media preferences are a strict, versioned payload shared with older
// clients, so settings missing from it stay with the web client
const LOCAL_DEVICE_SETTINGS = [
  'stereoInput',
  'microphoneBitrate',
  'screenAudioBitrate',
  'screenDegradationPreference'
] as const satisfies (keyof TDeviceSettings)[];

export const pickLocalDeviceSettings = (
  changes: Partial<TDeviceSettings>
): Partial<TDeviceSettings> =>
  Object.fromEntries(
    LOCAL_DEVICE_SETTINGS.filter((key) => changes[key] !== undefined).map(
      (key) => [key, changes[key]]
    )
  );
