import { useMuteStreamAudioByDefault } from '@/features/app/hooks';
import { useOwnUserId } from '@/features/server/users/hooks';
import { externalStreamsMapSelector } from '@/features/server/voice/selectors';
import {
  getLocalStorageItemAsJSON,
  LocalStorageKey,
  setLocalStorageItemAsJSON
} from '@/helpers/storage';
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react';
import { useSelector } from 'react-redux';
import {
  getExternalVolumeKey as buildExternalVolumeKey,
  getUserScreenVolumeKey as buildUserScreenVolumeKey,
  getOwnedExternalVolumeKeys
} from './helpers';
import { createVolumeStore, type TVolumeSettings } from './volume-store';

// volume keys are string-based for persistence
// user volumes: "user-{userId}"
// external stream volumes: "external-{pluginId}-{key}"
type TVolumeKey = string;

type TVolumeControlContext = ReturnType<typeof createVolumeStore> & {
  getUserVolumeKey: (userId: number) => TVolumeKey;
  getUserScreenVolumeKey: (userId: number) => TVolumeKey;
  getExternalVolumeKey: (pluginId: string, key: string) => TVolumeKey;
};

const VolumeControlContext = createContext<TVolumeControlContext | null>(null);

type TVolumeControlProviderProps = {
  children: React.ReactNode;
};

const loadVolumesFromStorage = (): TVolumeSettings => {
  try {
    return (
      getLocalStorageItemAsJSON<TVolumeSettings>(
        LocalStorageKey.VOLUME_SETTINGS
      ) ?? {}
    );
  } catch {
    return {};
  }
};

const saveVolumesToStorage = (volumes: TVolumeSettings) => {
  try {
    setLocalStorageItemAsJSON(LocalStorageKey.VOLUME_SETTINGS, volumes);
  } catch {
    // ignore
  }
};

const VOLUME_SAVE_DELAY_MS = 250;

const VolumeControlProvider = memo(
  ({ children }: TVolumeControlProviderProps) => {
    const pending = useRef<TVolumeSettings | undefined>(undefined);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const flush = useCallback(() => {
      clearTimeout(timer.current);
      if (pending.current) {
        saveVolumesToStorage(pending.current);
        pending.current = undefined;
      }
    }, []);

    const ownUserId = useOwnUserId();
    const externalStreamsMap = useSelector(externalStreamsMapSelector);
    const muteStreamAudioByDefault = useMuteStreamAudioByDefault();
    const ownedKeys = useMemo(
      () => getOwnedExternalVolumeKeys(externalStreamsMap, ownUserId),
      [externalStreamsMap, ownUserId]
    );
    const [control] = useState<TVolumeControlContext>(() => ({
      ...createVolumeStore(
        loadVolumesFromStorage(),
        ownedKeys,
        muteStreamAudioByDefault,
        (volumes) => {
          pending.current = volumes;
          clearTimeout(timer.current);
          timer.current = setTimeout(flush, VOLUME_SAVE_DELAY_MS);
        }
      ),
      getUserVolumeKey: (userId) => `user-${userId}`,
      getUserScreenVolumeKey: buildUserScreenVolumeKey,
      getExternalVolumeKey: buildExternalVolumeKey
    }));

    useLayoutEffect(() => {
      control.setDefaults(ownedKeys, muteStreamAudioByDefault);
    }, [control, ownedKeys, muteStreamAudioByDefault]);

    useEffect(() => {
      window.addEventListener('pagehide', flush);
      return () => {
        window.removeEventListener('pagehide', flush);
        flush();
      };
    }, [flush]);

    return (
      <VolumeControlContext.Provider value={control}>
        {children}
      </VolumeControlContext.Provider>
    );
  }
);

const useVolumeControl = () => {
  const context = useContext(VolumeControlContext);

  if (!context) {
    throw new Error(
      'useVolumeControl must be used within VolumeControlProvider'
    );
  }

  return context;
};

const useVolume = (key: TVolumeKey) => {
  const { getVolume, subscribe } = useVolumeControl();
  const subscribeToVolume = useCallback(
    (listener: () => void) => subscribe(key, listener),
    [key, subscribe]
  );
  const readVolume = useCallback(() => getVolume(key), [getVolume, key]);

  return useSyncExternalStore(subscribeToVolume, readVolume, readVolume);
};

export {
  useVolume,
  useVolumeControl,
  VolumeControlContext,
  VolumeControlProvider
};
export type { TVolumeControlContext, TVolumeKey };
