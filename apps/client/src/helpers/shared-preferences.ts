import {
  getPreferenceForStorageKey,
  readClientPreference,
  readClientPreferences,
  writeClientPreferences,
  type TClientPreferences
} from '@sharkord/shared';
import { isBundledClient } from './bundled-client';
import { getDesktopApi } from './desktop-api';
import { setStorageWriteListener } from './storage';

// Everything that keeps a copy of browser storage listens to this event. The
// browser itself only sends it to the other tabs of a page.
const notifyStorageListeners = () =>
  window.dispatchEvent(new StorageEvent('storage', { key: null }));

// The desktop app keeps personal settings once for all servers. Only its own
// client takes part, the interface of a server keeps them to itself.
const initializeSharedPreferences = () => {
  const desktopApi = getDesktopApi();
  const update = desktopApi?.updateClientPreferences;

  if (!isBundledClient() || !update) return;

  // ignored by the app unless this is the first server that provides them
  desktopApi.offerClientPreferences?.(readClientPreferences(localStorage));

  setStorageWriteListener((storageKey) => {
    const key = getPreferenceForStorageKey(storageKey);

    if (key) update({ [key]: readClientPreference(localStorage, key) });
  });

  desktopApi.onClientPreferences?.((preferences: TClientPreferences) => {
    writeClientPreferences(localStorage, preferences);
    notifyStorageListeners();
  });
};

export { initializeSharedPreferences };
