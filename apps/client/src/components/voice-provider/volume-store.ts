import { normalizeStreamVolume } from '@/helpers/stream-volume';
import { resolveVolume } from './helpers';

type TVolumeSettings = Record<string, number>;
type TListener = () => void;

const createVolumeStore = (
  initial: TVolumeSettings,
  ownedKeys: Set<string>,
  muteScreenByDefault: boolean,
  onChange: (volumes: TVolumeSettings) => void
) => {
  let volumes = initial;
  const previous = new Map<string, number>();
  const listeners = new Map<string, Set<TListener>>();
  const anyListeners = new Set<TListener>();

  const getVolume = (key: string) =>
    resolveVolume(volumes, key, ownedKeys, muteScreenByDefault);

  const setVolume = (key: string, value: number) => {
    const normalized = normalizeStreamVolume(value);
    if (normalized > 0) previous.set(key, normalized);
    if (volumes[key] === normalized) return;

    const before = getVolume(key);
    volumes = { ...volumes, [key]: normalized };
    onChange(volumes);
    if (before !== normalized)
      listeners.get(key)?.forEach((notify) => notify());
    anyListeners.forEach((notify) => notify());
  };

  return {
    getVolume,
    setVolume,
    toggleMute: (key: string) => {
      const current = getVolume(key);
      if (current > 0) previous.set(key, current);
      setVolume(key, current === 0 ? (previous.get(key) ?? 100) : 0);
    },
    subscribe: (key: string, notify: TListener) => {
      const subscribers = listeners.get(key) ?? new Set<TListener>();
      subscribers.add(notify);
      listeners.set(key, subscribers);

      return () => {
        subscribers.delete(notify);
        if (!subscribers.size) listeners.delete(key);
      };
    },
    // for plugins, which read volumes of arbitrary users while rendering
    getVolumes: () => volumes,
    subscribeToAny: (notify: TListener) => {
      anyListeners.add(notify);

      return () => {
        anyListeners.delete(notify);
      };
    },
    setDefaults: (nextOwnedKeys: Set<string>, nextMuteScreen: boolean) => {
      const before = new Map<string, number>();
      for (const key of listeners.keys()) before.set(key, getVolume(key));
      ownedKeys = nextOwnedKeys;
      muteScreenByDefault = nextMuteScreen;
      for (const [key, subscribers] of listeners) {
        if (before.get(key) !== getVolume(key)) {
          subscribers.forEach((notify) => notify());
        }
      }
    }
  };
};

export { createVolumeStore };
export type { TVolumeSettings };
