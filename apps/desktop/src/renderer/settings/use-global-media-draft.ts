import {
  createDefaultGlobalMediaPreferences,
  DEFAULT_BITRATE,
  normalizeDesktopMedia,
  parseGlobalMediaPreferences
} from '@sharkord/shared';
import { useSyncExternalStore } from 'react';
import type { TDesktopSettings } from '../../shared/types';
import { createMediaAutosave } from './media-autosave';

let queue: ReturnType<typeof createMediaAutosave> | undefined;

export const useGlobalMediaDraft = (settings: TDesktopSettings) => {
  // The trusted shell is the sole writer; retain its newest draft across tab
  // changes instead of reinitializing from an older IPC notification.
  const current = (queue ??= createMediaAutosave(
    normalizeDesktopMedia(
      settings.globalMedia ??
        createDefaultGlobalMediaPreferences(DEFAULT_BITRATE)
    ),
    async (draft) => {
      const validated = parseGlobalMediaPreferences(draft);
      if (!validated) throw new Error('Invalid media settings.');
      await window.desktop.updateSettings({ globalMedia: validated });
    }
  ));
  return {
    ...useSyncExternalStore(current.subscribe, current.getSnapshot),
    update: current.update,
    retry: current.retry
  };
};
