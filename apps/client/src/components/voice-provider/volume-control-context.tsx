import { useMuteStreamAudioByDefault } from '@/features/app/hooks';
import { useOwnUserId } from '@/features/server/users/hooks';
import { externalStreamsMapSelector } from '@/features/server/voice/selectors';
import {
  getLocalStorageItemAsJSON,
  LocalStorageKey,
  setLocalStorageItemAsJSON
} from '@/helpers/storage';
import { normalizeStreamVolume } from '@/helpers/stream-volume';
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { useSelector } from 'react-redux';
import {
  getExternalVolumeKey as buildExternalVolumeKey,
  getUserScreenVolumeKey as buildUserScreenVolumeKey,
  getOwnedExternalVolumeKeys,
  resolveVolume
} from './helpers';

// volume keys are string-based for persistence
// user volumes: "user-{userId}"
// external stream volumes: "external-{pluginId}-{key}"
type TVolumeKey = string;

type TVolumeSettings = Record<TVolumeKey, number>;

type TVolumeControlContext = {
  volumes: TVolumeSettings;
  getVolume: (key: TVolumeKey) => number;
  setVolume: (key: TVolumeKey, volume: number) => void;
  toggleMute: (key: TVolumeKey) => void;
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
    const [volumes, setVolumes] = useState<TVolumeSettings>(
      loadVolumesFromStorage
    );

    const savedVolumes = useRef(volumes);
    const pendingVolumes = useRef(volumes);
    const flushVolumes = useCallback(() => {
      if (savedVolumes.current === pendingVolumes.current) return;

      saveVolumesToStorage(pendingVolumes.current);
      savedVolumes.current = pendingVolumes.current;
    }, []);

    useEffect(() => {
      pendingVolumes.current = volumes;
      if (savedVolumes.current === volumes) return;

      const timeout = setTimeout(flushVolumes, VOLUME_SAVE_DELAY_MS);
      return () => clearTimeout(timeout);
    }, [flushVolumes, volumes]);

    useEffect(() => {
      window.addEventListener('pagehide', flushVolumes);
      return () => {
        window.removeEventListener('pagehide', flushVolumes);
        flushVolumes();
      };
    }, [flushVolumes]);

    const previousVolumesRef = useRef<TVolumeSettings>({});
    const ownUserId = useOwnUserId();
    const externalStreamsMap = useSelector(externalStreamsMapSelector);
    const muteStreamAudioByDefault = useMuteStreamAudioByDefault();

    const ownedKeys = useMemo(
      () => getOwnedExternalVolumeKeys(externalStreamsMap, ownUserId),
      [externalStreamsMap, ownUserId]
    );

    const getVolume = useCallback(
      (key: TVolumeKey): number =>
        resolveVolume(volumes, key, ownedKeys, muteStreamAudioByDefault),
      [volumes, ownedKeys, muteStreamAudioByDefault]
    );

    const setVolume = useCallback((key: TVolumeKey, volume: number) => {
      const normalized = normalizeStreamVolume(volume);
      setVolumes((prev) => {
        if (prev[key] === normalized) return prev;

        return { ...prev, [key]: normalized };
      });

      if (normalized > 0) {
        previousVolumesRef.current[key] = normalized;
      }
    }, []);

    const toggleMute = useCallback(
      (key: TVolumeKey) => {
        setVolumes((prev) => {
          const currentVolume = resolveVolume(
            prev,
            key,
            ownedKeys,
            muteStreamAudioByDefault
          );
          const isMuted = currentVolume === 0;
          const newVolume = isMuted
            ? (previousVolumesRef.current[key] ?? 100)
            : 0;

          if (!isMuted) {
            previousVolumesRef.current[key] = currentVolume;
          }

          return { ...prev, [key]: newVolume };
        });
      },
      [ownedKeys, muteStreamAudioByDefault]
    );

    const getUserVolumeKey = useCallback((userId: number): TVolumeKey => {
      return `user-${userId}`;
    }, []);

    const getUserScreenVolumeKey = useCallback(
      (userId: number): TVolumeKey => buildUserScreenVolumeKey(userId),
      []
    );

    const getExternalVolumeKey = useCallback(
      (pluginId: string, key: string): TVolumeKey =>
        buildExternalVolumeKey(pluginId, key),
      []
    );

    return (
      <VolumeControlContext.Provider
        value={{
          volumes,
          getVolume,
          setVolume,
          toggleMute,
          getUserVolumeKey,
          getUserScreenVolumeKey,
          getExternalVolumeKey
        }}
      >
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

export { useVolumeControl, VolumeControlContext, VolumeControlProvider };
export type { TVolumeControlContext, TVolumeKey };
