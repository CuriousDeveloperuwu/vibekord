import { voiceEffectsStore } from '@/helpers/audio-worklet/voice-effects';
import { getLocalStorageItemAsJSON, LocalStorageKey } from '@/helpers/storage';
import type { TDeviceSettings } from '@/types';
import {
  GLOBAL_MEDIA_SETTINGS_VERSION,
  parseGlobalMediaPreferences,
  pickGlobalDeviceSettings
} from '@sharkord/shared';
import { loadLocalEqProfiles } from './vocal-eq-profiles';

type TDevices = readonly (MediaDeviceInfo | undefined)[];
const labelFor = (id: string | undefined, list: TDevices): string | null => {
  if (id === 'default') return '';
  if (!id || id === 'communications') return null;
  return list.find((d) => d?.deviceId === id)?.label || null;
};
export const exportMediaPreferences = (
  settings: TDeviceSettings,
  inputs: TDevices,
  outputs: TDevices,
  cameras: TDevices
) => {
  const local =
    getLocalStorageItemAsJSON<TDeviceSettings>(
      LocalStorageKey.DEVICES_SETTINGS,
      settings
    ) ?? settings;
  const devices = pickGlobalDeviceSettings(local);
  const checked = parseGlobalMediaPreferences({
    version: GLOBAL_MEDIA_SETTINGS_VERSION,
    devices,
    effects: voiceEffectsStore.getLocalSnapshot(),
    profiles: loadLocalEqProfiles(),
    microphoneEqBindings: [],
    preferredDevices: {
      microphone: labelFor(local.microphoneId, inputs),
      playback: labelFor(local.playbackId, outputs),
      webcam: labelFor(local.webcamId, cameras)
    }
  });
  if (!checked)
    throw new Error('Local media settings contain unsupported values.');
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(checked, null, 2)], { type: 'application/json' })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'vibekord-media-settings.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
