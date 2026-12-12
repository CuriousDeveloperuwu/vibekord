import {
  isNativeCaptureBitrate,
  isNativeCaptureCodec,
  isNativeCaptureProfile,
  type TNativeCaptureCodec,
  type TNativeCaptureProfile
} from '@sharkord/shared';
import type { TScreenShareChoice } from './types';

// Storage is scoped to the current server origin and Electron session partition.
// Never store tokens, source IDs or audio selections here.
const STORAGE_KEY = 'vibekord:screen-share-preferences:v1';
type TScreenSharePreferences = {
  engine?: TScreenShareChoice['engine'];
  profile?: TNativeCaptureProfile;
  codec?: TNativeCaptureCodec;
  bitrate?: number;
};

const parseScreenSharePreferences = (
  raw: string | null
): TScreenSharePreferences => {
  if (!raw || raw.length > 4096) return {};
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return {
      ...(value.engine === 'obs' || value.engine === 'chromium'
        ? { engine: value.engine }
        : {}),
      ...(isNativeCaptureProfile(value.profile)
        ? { profile: value.profile }
        : {}),
      ...(isNativeCaptureCodec(value.codec) ? { codec: value.codec } : {}),
      ...(isNativeCaptureProfile(value.profile) &&
      isNativeCaptureBitrate(value.bitrate)
        ? { bitrate: value.bitrate }
        : {})
    };
  } catch {
    return {};
  }
};

const loadScreenSharePreferences = (): TScreenSharePreferences => {
  try {
    return parseScreenSharePreferences(localStorage.getItem(STORAGE_KEY));
  } catch {
    return {};
  }
};

const selectScreenShareEngine = (
  preferences: TScreenSharePreferences,
  nativeAvailable: boolean
) => (nativeAvailable ? (preferences.engine ?? 'obs') : 'chromium');

const saveScreenSharePreferences = (
  choice: TScreenShareChoice,
  nativeAvailable: boolean
) => {
  // An unavailable native engine or a forced fallback must not overwrite the
  // user's preferred engine. Retain the OBS profile when choosing Chromium.
  if (!nativeAvailable) return;
  const previous = loadScreenSharePreferences();
  const next: TScreenSharePreferences =
    choice.engine === 'obs'
      ? {
          engine: choice.engine,
          profile: choice.profile,
          codec: choice.codec,
          bitrate: choice.bitrate
        }
      : { ...previous, engine: choice.engine };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Restricted storage must not prevent a screen share.
  }
};

export {
  loadScreenSharePreferences,
  parseScreenSharePreferences,
  saveScreenSharePreferences,
  selectScreenShareEngine
};
