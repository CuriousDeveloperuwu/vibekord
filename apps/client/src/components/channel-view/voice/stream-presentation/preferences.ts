import {
  getLocalStorageItemAsJSON,
  LocalStorageKey,
  setLocalStorageItemAsJSON
} from '@/helpers/storage';
import { useCallback, useSyncExternalStore } from 'react';
import {
  defaultPresentation,
  normalizePresentation,
  type TPresentationPreferences
} from './model';

const LIMIT = 128;
const FORMAT = 2;
let entries: Map<string, TPresentationPreferences> | undefined;
const listeners = new Set<() => void>();

const getEntries = () => {
  if (entries) return entries;
  const saved = getLocalStorageItemAsJSON<unknown>(
    LocalStorageKey.STREAM_PRESENTATION
  );
  entries = new Map();
  if (Array.isArray(saved)) {
    for (const entry of saved.slice(-LIMIT)) {
      if (Array.isArray(entry) && typeof entry[0] === 'string') {
        const prefs = normalizePresentation(entry[1]);
        if (entry[2] !== FORMAT) prefs.contentRatio = 'original';
        entries.set(entry[0], prefs);
      }
    }
  }
  return entries;
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useStreamPresentation = (key: string) => {
  const getSnapshot = useCallback(() => {
    const saved = getEntries();
    return saved.get(key) ?? defaultPresentation;
  }, [key]);
  const prefs = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => defaultPresentation
  );
  const update = useCallback(
    (patch: Partial<TPresentationPreferences>) => {
      const saved = getEntries();
      const next = normalizePresentation({
        ...(saved.get(key) ?? defaultPresentation),
        ...patch
      });
      saved.delete(key);
      saved.set(key, next);
      if (saved.size > LIMIT) {
        const oldest = saved.keys().next();
        if (!oldest.done) saved.delete(oldest.value);
      }
      const snapshot = Array.from(saved.entries(), ([key, prefs]) => [
        key,
        prefs,
        FORMAT
      ]);
      setLocalStorageItemAsJSON(LocalStorageKey.STREAM_PRESENTATION, snapshot);
      for (const listener of listeners) listener();
    },
    [key]
  );
  return { prefs, update };
};
