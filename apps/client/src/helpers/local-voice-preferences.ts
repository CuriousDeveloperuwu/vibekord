import { useSyncExternalStore } from 'react';
import {
  getLocalStorageItemAsJSON,
  LocalStorageKey,
  setLocalStorageItemAsJSON
} from './storage';

import {
  normalizeLocalVoicePreferences,
  toggleStreamerPreference,
  type TLocalVoicePreferences
} from './local-voice-preferences-model';
export { streamerPreferenceKey } from './local-voice-preferences-model';

const load = () =>
  normalizeLocalVoicePreferences(
    getLocalStorageItemAsJSON<TLocalVoicePreferences>(
      LocalStorageKey.LOCAL_VOICE_PREFERENCES
    )
  );
let preferences = load();
const listeners = new Set<() => void>();
const getSnapshot = () => preferences;
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (
      event.key === LocalStorageKey.LOCAL_VOICE_PREFERENCES ||
      event.key === null
    ) {
      preferences = load();
      emit();
    }
  });
}

const update = (patch: Partial<TLocalVoicePreferences>) => {
  preferences = { ...preferences, ...patch };
  setLocalStorageItemAsJSON(
    LocalStorageKey.LOCAL_VOICE_PREFERENCES,
    preferences
  );
  emit();
};

export const useLocalVoicePreferences = () =>
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
export const setClippingDisabled = (clippingDisabled: boolean) =>
  update({ clippingDisabled });
export const setHideVoiceGames = (hideVoiceGames: boolean) =>
  update({ hideVoiceGames });
export const setStreamerClippingDisabled = (key: string, disabled: boolean) =>
  update({
    disabledStreamers: toggleStreamerPreference(preferences, key, disabled)
  });
