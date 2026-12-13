import { voiceEffectsStore } from '@/helpers/audio-worklet/voice-effects';
import { getDesktopApi } from '@/helpers/desktop-api';
import {
  parseSharedMediaPreferences,
  type TSharedMediaPreferences
} from '@sharkord/shared';
import { useEffect, useState } from 'react';

export const useDesktopMediaPreferences = () => {
  const getPreferences = getDesktopApi()?.getGlobalMediaPreferences;
  const [preferences, setPreferences] =
    useState<TSharedMediaPreferences | null>(null);
  const [ready, setReady] = useState(!getPreferences);
  useEffect(() => {
    if (!getPreferences) return;
    let alive = true;
    let pending = false;
    let last: string | undefined;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const raw = await getPreferences();
        if (!alive) return;
        const next = raw === null ? null : parseSharedMediaPreferences(raw);
        if (raw !== null && next === null) return;
        const key = JSON.stringify(next);
        if (key !== last) {
          last = key;
          voiceEffectsStore.setGlobal(next?.effects ?? null);
          setPreferences(next);
        }
      } catch {
        /* do not drop a working global config on transient IPC failure */
      } finally {
        pending = false;
        if (alive) setReady(true);
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 2000);
    const timeout = window.setTimeout(() => {
      if (alive) setReady(true);
    }, 3000);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      alive = false;
      window.clearInterval(interval);
      window.clearTimeout(timeout);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      voiceEffectsStore.setGlobal(null);
    };
  }, [getPreferences]);
  return { preferences, ready };
};
