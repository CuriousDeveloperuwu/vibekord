import {
  AUDIO_BITRATES_KBPS,
  DEFAULT_AUDIO_BITRATE_KBPS,
  DEFAULT_MICROPHONE_BITRATE_KBPS,
  MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
} from '@/helpers/audio-gate';
import { voiceLogger } from '@/helpers/browser-logger';
import {
  getRestrictOwnAudioSupport,
  getSuppressLocalAudioPlaybackSupport
} from '@/helpers/get-display-media-support';
import { isDesktopApp } from '@/helpers/is-desktop-app';
import { onStorageChange } from '@/helpers/on-storage-change';
import {
  getLocalStorageItemAsJSON,
  LocalStorageKey,
  setLocalStorageItemAsJSON
} from '@/helpers/storage';
import { useDesktopMediaPreferences } from '@/hooks/use-desktop-media-preferences';
import {
  NoiseSuppression,
  Resolution,
  ScreenContentHint,
  ScreenCursor,
  ScreenDegradationPreference,
  VideoCodec,
  type TDeviceSettings
} from '@/types';
import {
  DEFAULT_BITRATE,
  resolveDesktopPreferredDevice,
  type TSharedMediaPreferences
} from '@sharkord/shared';
import {
  createContext,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { pickLocalDeviceSettings } from './local-device-settings';

const getDefaultDeviceSettings = (): TDeviceSettings => ({
  microphoneId: undefined,
  playbackId: undefined,
  webcamId: undefined,
  webcamResolution: Resolution['720p'],
  webcamFramerate: 30,
  echoCancellation: true,
  noiseSuppression: NoiseSuppression.DEEPFILTERNET,
  autoGainControl: true,
  noiseGateEnabled: false,
  noiseGateThresholdDb: MICROPHONE_GATE_DEFAULT_THRESHOLD_DB,
  stereoInput: false,
  microphoneBitrate: DEFAULT_MICROPHONE_BITRATE_KBPS,
  shareSystemAudio: true,
  restrictOwnAudio: getRestrictOwnAudioSupport(),
  suppressLocalAudioPlayback: false,
  mirrorOwnVideo: false,
  simulcastEnabled: !isDesktopApp(),
  screenResolution: Resolution['720p'],
  screenFramerate: 30,
  screenCodec: isDesktopApp() ? VideoCodec.H264 : VideoCodec.AUTO,
  screenBitrate: DEFAULT_BITRATE,
  screenAudioBitrate: DEFAULT_AUDIO_BITRATE_KBPS,
  screenCursor: ScreenCursor.ALWAYS,
  screenContentHint: ScreenContentHint.DETAIL,
  screenDegradationPreference: ScreenDegradationPreference.AUTO
});

const getValidAudioBitrate = (bitrate: number | undefined, fallback: number) =>
  bitrate && AUDIO_BITRATES_KBPS.includes(bitrate) ? bitrate : fallback;

const resolveDeviceId = (
  savedId: string | undefined,
  availableDevices: (MediaDeviceInfo | undefined)[]
): string => {
  if (savedId && availableDevices.some((d) => d?.deviceId === savedId)) {
    return savedId;
  }

  const defaultDevice = availableDevices.find((d) => d?.deviceId === 'default');

  if (defaultDevice) return defaultDevice.deviceId;

  return availableDevices[0]?.deviceId ?? 'default';
};

const normalizeDevices = (
  devices: MediaDeviceInfo[],
  kind: MediaDeviceKind
) => {
  const seen = new Set<string>();
  const normalized: MediaDeviceInfo[] = [];

  for (const device of devices) {
    if (!device.deviceId && !device.label) {
      continue;
    }

    const dedupeKey =
      device.deviceId || `${kind}-fallback-${device.groupId || 'default'}`;

    if (seen.has(dedupeKey)) {
      continue;
    }

    seen.add(dedupeKey);
    normalized.push(device);
  }

  normalized.sort((a, b) => {
    if (a.deviceId === 'default') return -1;
    if (b.deviceId === 'default') return 1;

    return a.label.localeCompare(b.label);
  });

  return normalized;
};

export type TDevicesProvider = {
  loading: boolean;
  devices: TDeviceSettings;
  globalMedia: TSharedMediaPreferences | null;
  inputDevices: (MediaDeviceInfo | undefined)[];
  playbackDevices: (MediaDeviceInfo | undefined)[];
  videoDevices: (MediaDeviceInfo | undefined)[];
  saveDevices: (changes: Partial<TDeviceSettings>) => void;
  loadDevices: () => Promise<void>;
};

const DevicesProviderContext = createContext<TDevicesProvider>({
  loading: true,
  devices: getDefaultDeviceSettings(),
  globalMedia: null,
  inputDevices: [],
  playbackDevices: [],
  videoDevices: [],
  saveDevices: () => {},
  loadDevices: () => Promise.resolve()
});

type TDevicesProviderProps = {
  children: React.ReactNode;
};

const DevicesProvider = memo(({ children }: TDevicesProviderProps) => {
  const [loading, setLoading] = useState(true);
  const { preferences: globalMedia, ready: desktopMediaReady } =
    useDesktopMediaPreferences();
  const [devices, setDevices] = useState<TDeviceSettings>(() =>
    getDefaultDeviceSettings()
  );
  const [inputDevices, setInputDevices] = useState<
    (MediaDeviceInfo | undefined)[]
  >([]);
  const [playbackDevices, setPlaybackDevices] = useState<
    (MediaDeviceInfo | undefined)[]
  >([]);
  const [videoDevices, setVideoDevices] = useState<
    (MediaDeviceInfo | undefined)[]
  >([]);
  const [devicesEnumerated, setDevicesEnumerated] = useState(false);
  const initializedRef = useRef(false);
  const devicesRef = useRef(devices);

  // written in an effect rather than during render: a render that is never committed would
  // otherwise leave the ref holding a value no one else can see. only read from callbacks,
  // which always run after commit
  useEffect(() => {
    devicesRef.current = devices;
  }, [devices]);

  const { t } = useTranslation();

  const loadDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setDevicesEnumerated(true);

      return;
    }

    try {
      const allDevices = await navigator.mediaDevices.enumerateDevices();

      voiceLogger.info('devices: enumerated', {
        audioInputs: allDevices.filter((d) => d.kind === 'audioinput').length,
        audioOutputs: allDevices.filter((d) => d.kind === 'audiooutput').length,
        videoInputs: allDevices.filter((d) => d.kind === 'videoinput').length
      });

      setInputDevices(
        normalizeDevices(
          allDevices.filter((d) => d.kind === 'audioinput'),
          'audioinput'
        )
      );

      setPlaybackDevices(
        normalizeDevices(
          allDevices.filter((d) => d.kind === 'audiooutput'),
          'audiooutput'
        )
      );

      setVideoDevices(
        normalizeDevices(
          allDevices.filter((d) => d.kind === 'videoinput'),
          'videoinput'
        )
      );
    } catch (error) {
      toast.error(t('failedLoadDevices'));
      voiceLogger.error('devices: enumeration failed', error);
    } finally {
      setDevicesEnumerated(true);
    }
  }, [t]);

  useEffect(() => {
    loadDevices();

    if (!navigator.mediaDevices?.addEventListener) return;

    const onDeviceChange = () => {
      voiceLogger.info('devices: device list changed');
      loadDevices();
    };

    navigator.mediaDevices.addEventListener('devicechange', onDeviceChange);

    return () => {
      navigator.mediaDevices.removeEventListener(
        'devicechange',
        onDeviceChange
      );
    };
  }, [loadDevices]);

  const preferredMic = globalMedia?.preferredDevices.microphone;
  const preferredPlayback = globalMedia?.preferredDevices.playback;
  const preferredCamera = globalMedia?.preferredDevices.webcam;
  useEffect(() => {
    if (
      preferredMic !== undefined ||
      preferredPlayback !== undefined ||
      preferredCamera !== undefined
    )
      void loadDevices();
  }, [loadDevices, preferredMic, preferredPlayback, preferredCamera]);

  const saveDevices = useCallback(
    (changes: Partial<TDeviceSettings>) => {
      // A compatible desktop owns the shared media preferences. Only the settings
      // it does not know about are written here.
      const next = {
        ...devicesRef.current,
        ...(globalMedia ? pickLocalDeviceSettings(changes) : changes)
      };
      devicesRef.current = next;
      setDevices(next);
      setLocalStorageItemAsJSON<TDeviceSettings>(
        LocalStorageKey.DEVICES_SETTINGS,
        next
      );
    },
    [globalMedia]
  );

  useEffect(
    () =>
      onStorageChange([LocalStorageKey.DEVICES_SETTINGS], () => {
        if (!initializedRef.current) return;

        const { stereoInput, microphoneBitrate, ...stream } = {
          ...getDefaultDeviceSettings(),
          ...getLocalStorageItemAsJSON<Partial<TDeviceSettings>>(
            LocalStorageKey.DEVICES_SETTINGS
          )
        };
        const next = {
          ...devicesRef.current,
          stereoInput,
          microphoneBitrate: getValidAudioBitrate(
            microphoneBitrate,
            DEFAULT_MICROPHONE_BITRATE_KBPS
          ),
          screenAudioBitrate: getValidAudioBitrate(
            stream.screenAudioBitrate,
            DEFAULT_AUDIO_BITRATE_KBPS
          ),
          screenDegradationPreference: stream.screenDegradationPreference
        };

        devicesRef.current = next;
        setDevices(next);
      }),
    []
  );

  useEffect(() => {
    if (!devicesEnumerated) return;

    if (!initializedRef.current) {
      initializedRef.current = true;

      const savedSettings = getLocalStorageItemAsJSON<TDeviceSettings>(
        LocalStorageKey.DEVICES_SETTINGS
      );
      const defaultDeviceSettings = getDefaultDeviceSettings();

      let base: TDeviceSettings;

      if (savedSettings) {
        const noiseSuppressionValues = Object.values(
          NoiseSuppression
        ) as string[];

        const rawNs = savedSettings.noiseSuppression as unknown;
        const noiseSuppression: NoiseSuppression =
          rawNs === NoiseSuppression.DTLN || rawNs === undefined
            ? NoiseSuppression.DEEPFILTERNET
            : noiseSuppressionValues.includes(rawNs as string)
              ? (rawNs as NoiseSuppression)
              : rawNs === true
                ? NoiseSuppression.STANDARD
                : rawNs === false
                  ? NoiseSuppression.NONE
                  : NoiseSuppression.DEEPFILTERNET;

        const restrictOwnAudio = defaultDeviceSettings.restrictOwnAudio
          ? (savedSettings.restrictOwnAudio ?? true)
          : false;

        base = {
          ...defaultDeviceSettings,
          ...savedSettings,
          noiseSuppression,
          restrictOwnAudio,
          microphoneBitrate: getValidAudioBitrate(
            savedSettings.microphoneBitrate,
            DEFAULT_MICROPHONE_BITRATE_KBPS
          ),
          screenAudioBitrate: getValidAudioBitrate(
            savedSettings.screenAudioBitrate,
            DEFAULT_AUDIO_BITRATE_KBPS
          )
        };
      } else {
        base = defaultDeviceSettings;
      }

      const resolved: TDeviceSettings = {
        ...base,
        microphoneId: resolveDeviceId(base.microphoneId, inputDevices),
        playbackId: resolveDeviceId(base.playbackId, playbackDevices),
        webcamId: resolveDeviceId(base.webcamId, videoDevices)
      };

      setDevices(resolved);
      setLocalStorageItemAsJSON(LocalStorageKey.DEVICES_SETTINGS, resolved);
      setLoading(false);

      return;
    }

    const prev = devicesRef.current;
    const microphoneId = resolveDeviceId(prev.microphoneId, inputDevices);
    const playbackId = resolveDeviceId(prev.playbackId, playbackDevices);
    const webcamId = resolveDeviceId(prev.webcamId, videoDevices);

    if (
      microphoneId === prev.microphoneId &&
      playbackId === prev.playbackId &&
      webcamId === prev.webcamId
    ) {
      return;
    }

    const updated = { ...prev, microphoneId, playbackId, webcamId };

    setDevices(updated);
    setLocalStorageItemAsJSON(LocalStorageKey.DEVICES_SETTINGS, updated);
  }, [devicesEnumerated, inputDevices, playbackDevices, videoDevices]);

  const effectiveDevices = useMemo<TDeviceSettings>(() => {
    if (!globalMedia) return devices;
    const d = globalMedia.devices;
    const preferred = globalMedia.preferredDevices;
    return {
      ...devices,
      ...d,
      noiseSuppression: d.noiseSuppression as NoiseSuppression,
      webcamResolution: d.webcamResolution as Resolution,
      screenResolution: d.screenResolution as Resolution,
      screenCodec: d.screenCodec as VideoCodec,
      screenCursor: d.screenCursor as ScreenCursor,
      screenContentHint: d.screenContentHint as ScreenContentHint,
      restrictOwnAudio: d.restrictOwnAudio && getRestrictOwnAudioSupport(),
      suppressLocalAudioPlayback:
        d.suppressLocalAudioPlayback && getSuppressLocalAudioPlaybackSupport(),
      microphoneId: resolveDesktopPreferredDevice(
        preferred.microphone,
        inputDevices
      ),
      playbackId: resolveDesktopPreferredDevice(
        preferred.playback,
        playbackDevices
      ),
      webcamId: resolveDesktopPreferredDevice(preferred.webcam, videoDevices)
    };
  }, [devices, globalMedia, inputDevices, playbackDevices, videoDevices]);

  const contextValue = useMemo<TDevicesProvider>(
    () => ({
      loading: loading || !desktopMediaReady,
      devices: effectiveDevices,
      globalMedia,
      inputDevices,
      playbackDevices,
      videoDevices,
      saveDevices,
      loadDevices
    }),
    [
      loading,
      desktopMediaReady,
      effectiveDevices,
      globalMedia,
      inputDevices,
      playbackDevices,
      videoDevices,
      saveDevices,
      loadDevices
    ]
  );

  return (
    <DevicesProviderContext.Provider value={contextValue}>
      {children}
    </DevicesProviderContext.Provider>
  );
});

export { DevicesProvider, DevicesProviderContext };
