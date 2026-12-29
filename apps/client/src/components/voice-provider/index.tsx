import { VoiceMinigamesProvider } from '@/components/voice-minigames';
import { usePushToTalkActive } from '@/features/app/hooks';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { SoundType } from '@/features/server/types';
import { updateOwnVoiceState } from '@/features/server/voice/actions';
import { useOwnVoiceState } from '@/features/server/voice/hooks';
import { store } from '@/features/store';
import { releaseCaptureResources } from '@/helpers/media-capture-resources';
import { playSound } from '@/helpers/sounds';
import { useNativePreview } from './hooks/use-native-preview';
import { createPacketHealth } from './packet-health';
import { readMediaStats } from './read-media-stats';
import { setRtpPriority } from './rtp-priority';

import { recordBrowserDiagnostic } from '@/helpers/browser-diagnostics';
import { voiceLogger } from '@/helpers/browser-logger';
import { getDesktopApi } from '@/helpers/desktop-api';
import {
  getDesktopSystemAudioTrack,
  stopDesktopSystemAudio
} from '@/helpers/desktop-system-audio';
import {
  getRestrictOwnAudioSupport,
  getSuppressLocalAudioPlaybackSupport
} from '@/helpers/get-display-media-support';
import { releaseStalePictureInPicture } from '@/helpers/picture-in-picture';
import { registerVoiceDebugSource } from '@/helpers/voice-debug';
import { useScreenShareSupport } from '@/hooks/use-screen-share-support';
import { getTRPCClient } from '@/lib/trpc';
import {
  ScreenDegradationPreference,
  VideoCodec,
  type TStreamQuality
} from '@/types';
import {
  clampStreamBitrate,
  DEFAULT_BITRATE,
  getErrorMessage,
  getResWidthHeight,
  StreamKind,
  type ConsumerType,
  type TNativeSourceLoss,
  type TPausableStreamKind,
  type TSourceLossState,
  type TStreamQualityLayer,
  type TVoiceUserState
} from '@sharkord/shared';
import type { Device } from 'mediasoup-client';
import type {
  ProducerOptions,
  RtpCapabilities,
  RtpCodecCapability
} from 'mediasoup-client/types';
import {
  createContext,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useDevices } from '../devices-provider/hooks/use-devices';
import { VoicePopout } from '../voice-popout';
import { startAdaptiveScreenShare } from './adaptive-screen-share';
import { captureLeagueWindow } from './capture-league-window';
import { createConsumerVisibilitySync } from './consumer-visibility-sync';
import {
  clearVoiceControlsBridge,
  setVoiceControlsBridge
} from './controls-bridge';
import { DetachedStreams } from './detached-streams';
import {
  filterDisplayAudio,
  getDisplayAudioHints
} from './display-audio-scope';
import { FloatingPinnedCard } from './floating-pinned-card';
import {
  getPreferredScreenCodec,
  getRemoteConsumerTypeKey,
  getStreamQualityStorageKey,
  isVisibilityPausedKind,
  loadStreamQualitiesFromStorage,
  normalizeStreamQuality,
  savePausedStreamToStorage,
  saveStreamQualitiesToStorage,
  setRecordFlag,
  type TRemoteConsumerTypes,
  type TRemoteQualityLayers,
  type TStreamQualitySettings
} from './helpers';
import { useJoinVoice } from './hooks/use-join-voice';
import { useLocalStreams } from './hooks/use-local-streams';
import { useMicrophoneCapture } from './hooks/use-microphone-capture';
import { useRemoteStreams } from './hooks/use-remote-streams';
import { useTransportStats } from './hooks/use-transport-stats';
import { useTransports } from './hooks/use-transports';
import {
  useVoiceControls,
  type TScreenShareOptions
} from './hooks/use-voice-controls';
import { useVoiceEvents } from './hooks/use-voice-events';
import { useVoiceHotkeys } from './hooks/use-voice-hotkeys';
import { useVoiceSessionRecovery } from './hooks/use-voice-session-recovery';
import { monitorVideoDiagnostics } from './hooks/video-diagnostics';
import { limitScreenCapture } from './screen-capture-limits';
import { preferScreenShareFrameRate } from './screen-share-degradation';
import { maintainScreenShare } from './screen-share-recovery';
import { VoiceStatsContext } from './stats-context';

type AudioVideoRefs = {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  screenShareRef: React.RefObject<HTMLVideoElement | null>;
  screenShareAudioRef: React.RefObject<HTMLAudioElement | null>;
  externalAudioRef: React.RefObject<HTMLAudioElement | null>;
  externalVideoRef: React.RefObject<HTMLVideoElement | null>;
};

type TVideoProducerAppData = {
  kind: StreamKind;
  qualityLayers?: TStreamQualityLayer[];
};

type TRefsKey = number | `external:${number}`;

export type { AudioVideoRefs };

const MEDIA_RECONCILE_INTERVAL_MS = 2000;

enum ConnectionStatus {
  DISCONNECTED = 'disconnected',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  FAILED = 'failed'
}

export type TVoiceProvider = {
  loading: boolean;
  connectionStatus: ConnectionStatus;
  audioVideoRefsMap: Map<TRefsKey, AudioVideoRefs>;
  ownVoiceState: TVoiceUserState;
  isScreenShareSupported: boolean;
  getOrCreateRefs: (remoteId: number, isExternal?: boolean) => AudioVideoRefs;
  getConsumerCodec: (remoteId: number, kind: StreamKind) => string | undefined;
  getStreamQuality: (remoteId: number, kind: StreamKind) => TStreamQuality;
  getStreamQualityLayers: (
    remoteId: number,
    kind: StreamKind
  ) => TStreamQualityLayer[];
  setStreamQuality: (
    remoteId: number,
    kind: StreamKind.VIDEO | StreamKind.SCREEN | StreamKind.EXTERNAL_VIDEO,
    quality: TStreamQuality
  ) => Promise<void>;
  isSimulcastConsumer: (remoteId: number, kind: StreamKind) => boolean;
  isStreamPaused: (remoteId: number, kind: StreamKind) => boolean;
  isStreamUnplayable: (remoteId: number, kind: StreamKind) => boolean;
  leagueFollowActive: boolean;
  sourceLoss: TSourceLossState | null;
  actOnSourceLoss: (action: 'wait' | 'stop') => void;
  disableLeagueFollow: () => void;
  setStreamPaused: (
    remoteId: number,
    kind: TPausableStreamKind,
    paused: boolean
  ) => Promise<void>;
  setStreamVisible: (
    remoteId: number,
    kind: TPausableStreamKind,
    visible: boolean
  ) => void;
  join: (channelId: number) => Promise<boolean>;
} & Pick<
  ReturnType<typeof useLocalStreams>,
  | 'localAudioStream'
  | 'localVideoStream'
  | 'localScreenShareStream'
  | 'localScreenShareAudioStream'
> &
  Pick<
    ReturnType<typeof useRemoteStreams>,
    'remoteUserStreams' | 'externalStreams'
  > &
  Omit<ReturnType<typeof useVoiceControls>, 'toggleQuickStream'>;

const VoiceProviderContext = createContext<TVoiceProvider>({
  loading: false,
  connectionStatus: ConnectionStatus.DISCONNECTED,
  audioVideoRefsMap: new Map(),
  isScreenShareSupported: false,
  getOrCreateRefs: () => ({
    videoRef: { current: null },
    audioRef: { current: null },
    screenShareRef: { current: null },
    screenShareAudioRef: { current: null },
    externalAudioRef: { current: null },
    externalVideoRef: { current: null }
  }),
  getConsumerCodec: () => undefined,
  getStreamQuality: () => ({ mode: 'auto' }),
  getStreamQualityLayers: () => [],
  setStreamQuality: () => Promise.resolve(),
  isSimulcastConsumer: () => false,
  isStreamPaused: () => false,
  isStreamUnplayable: () => false,
  leagueFollowActive: false,
  sourceLoss: null,
  actOnSourceLoss: () => {},
  disableLeagueFollow: () => {},
  setStreamPaused: () => Promise.resolve(),
  setStreamVisible: () => {},
  join: () => Promise.resolve(false),
  toggleMic: () => Promise.resolve(),
  toggleSound: () => Promise.resolve(),
  toggleWebcam: () => Promise.resolve(),
  toggleScreenShare: () => Promise.resolve(),
  switchScreenShare: () => Promise.resolve(),
  ownVoiceState: {
    micMuted: false,
    soundMuted: false,
    webcamEnabled: false,
    sharingScreen: false,
    serverMuted: false
  },
  localAudioStream: undefined,
  localVideoStream: undefined,
  localScreenShareStream: undefined,
  localScreenShareAudioStream: undefined,

  remoteUserStreams: {},
  externalStreams: {}
});

type TVoiceProviderProps = {
  children: React.ReactNode;
};

const VoiceProvider = memo(({ children }: TVoiceProviderProps) => {
  const { t } = useTranslation('common');
  const [loading, setLoading] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    ConnectionStatus.DISCONNECTED
  );
  const routerRtpCapabilities = useRef<RtpCapabilities | null>(null);
  const deviceRtpCapabilities = useRef<RtpCapabilities | null>(null);
  const sendRtpCapabilities = useRef<RtpCapabilities | null>(null);
  const audioVideoRefsMap = useRef<Map<TRefsKey, AudioVideoRefs>>(new Map());
  const previousVoiceChannelIdRef = useRef<number | undefined>(undefined);
  const [streamQualities, setStreamQualities] =
    useState<TStreamQualitySettings>(loadStreamQualitiesFromStorage);
  const [remoteConsumerTypes, setRemoteConsumerTypes] =
    useState<TRemoteConsumerTypes>({});
  const [remoteQualityLayers, setRemoteQualityLayers] =
    useState<TRemoteQualityLayers>({});
  const [remotePausedStreams, setRemotePausedStreams] = useState<
    Record<string, boolean>
  >({});
  const [remoteUnplayableStreams, setRemoteUnplayableStreams] = useState<
    Record<string, boolean>
  >({});
  const currentVoiceChannelId = useCurrentVoiceChannelId();
  const ownVoiceState = useOwnVoiceState();
  const nativePreviewStream = useNativePreview(
    ownVoiceState.nativeScreenShare === true
  );
  const pushToTalk = usePushToTalkActive();
  const { devices } = useDevices();
  const { isScreenShareSupported } = useScreenShareSupport();

  const getStreamQuality = useCallback(
    (remoteId: number, kind: StreamKind): TStreamQuality => {
      const storageKey = getStreamQualityStorageKey(remoteId, kind);
      const consumerKey = getRemoteConsumerTypeKey(remoteId, kind);
      const layers = remoteQualityLayers[consumerKey] ?? [];

      return normalizeStreamQuality(streamQualities[storageKey], layers);
    },
    [remoteQualityLayers, streamQualities]
  );

  const getStreamQualityLayers = useCallback(
    (remoteId: number, kind: StreamKind): TStreamQualityLayer[] => {
      const consumerKey = getRemoteConsumerTypeKey(remoteId, kind);

      return remoteQualityLayers[consumerKey] ?? [];
    },
    [remoteQualityLayers]
  );

  const setRemoteStreamQualityLayers = useCallback(
    (remoteId: number, kind: StreamKind, layers: TStreamQualityLayer[]) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      setRemoteQualityLayers((prev) => {
        if (layers.length === 0) {
          const next = { ...prev };

          delete next[key];

          return next;
        }

        return { ...prev, [key]: layers };
      });
    },
    []
  );

  const remotePausedStreamsRef = useRef(remotePausedStreams);

  useEffect(() => {
    remotePausedStreamsRef.current = remotePausedStreams;
  }, [remotePausedStreams]);

  const setRemoteStreamPaused = useCallback(
    (remoteId: number, kind: StreamKind, paused: boolean) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      // the visibility must not be compared with a choice that is not rendered yet
      remotePausedStreamsRef.current = setRecordFlag(
        remotePausedStreamsRef.current,
        key,
        paused
      );
      setRemotePausedStreams((prev) => setRecordFlag(prev, key, paused));
    },
    []
  );

  const setRemoteStreamUnplayable = useCallback(
    (remoteId: number, kind: StreamKind, unplayable: boolean) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      setRemoteUnplayableStreams((prev) =>
        setRecordFlag(prev, key, unplayable)
      );
    },
    []
  );

  const isStreamUnplayable = useCallback(
    (remoteId: number, kind: StreamKind): boolean => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      return !!remoteUnplayableStreams[key];
    },
    [remoteUnplayableStreams]
  );

  const streamViewerCounts = useRef(new Map<string, number>());
  const syncStreamVisibilityRef =
    useRef<ReturnType<typeof createConsumerVisibilitySync>>(undefined);
  const handleVisibilityMissed = useCallback(
    (remoteId: number, kind: StreamKind) => {
      if (isVisibilityPausedKind(kind)) {
        void syncStreamVisibilityRef.current?.(remoteId, kind);
      }
    },
    []
  );

  const isStreamHidden = useCallback((remoteId: number, kind: StreamKind) => {
    if (!isVisibilityPausedKind(kind)) return false;

    const key = getRemoteConsumerTypeKey(remoteId, kind);

    return !streamViewerCounts.current.has(key);
  }, []);

  const isStreamPaused = useCallback(
    (remoteId: number, kind: StreamKind): boolean => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      return !!remotePausedStreams[key];
    },
    [remotePausedStreams]
  );

  const clearRemoteConsumerMetadata = useCallback(() => {
    setRemoteConsumerTypes({});
    setRemoteQualityLayers({});
    setRemotePausedStreams({});
    setRemoteUnplayableStreams({});
  }, []);

  const shouldShowQualityPicker = useCallback(
    (remoteId: number, kind: StreamKind): boolean => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      return (
        remoteConsumerTypes[key] === 'simulcast' &&
        (remoteQualityLayers[key]?.length ?? 0) > 0
      );
    },
    [remoteConsumerTypes, remoteQualityLayers]
  );

  const setRemoteConsumerType = useCallback(
    (
      remoteId: number,
      kind: StreamKind,
      consumerType: ConsumerType | undefined
    ) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      setRemoteConsumerTypes((prev) => {
        if (consumerType === undefined) {
          const next = { ...prev };

          delete next[key];

          return next;
        }

        return { ...prev, [key]: consumerType };
      });
    },
    []
  );

  const isSimulcastConsumer = useCallback(
    (remoteId: number, kind: StreamKind): boolean => {
      return shouldShowQualityPicker(remoteId, kind);
    },
    [shouldShowQualityPicker]
  );

  const setStreamQuality = useCallback(
    async (
      remoteId: number,
      kind: StreamKind.VIDEO | StreamKind.SCREEN | StreamKind.EXTERNAL_VIDEO,
      quality: TStreamQuality
    ) => {
      setStreamQualities((prev) => {
        const next = {
          ...prev,
          [getStreamQualityStorageKey(remoteId, kind)]: quality
        };

        saveStreamQualitiesToStorage(next);

        return next;
      });

      if (!shouldShowQualityPicker(remoteId, kind)) return;

      const client = getTRPCClient();

      try {
        await client.voice.setConsumerQuality.mutate({
          remoteId,
          kind,
          quality
        });

        voiceLogger.info('consumer: quality changed', {
          remoteId,
          kind,
          quality
        });
      } catch (error) {
        voiceLogger.error('consumer: quality change failed', error, {
          remoteId,
          kind,
          quality
        });
      }
    },
    [shouldShowQualityPicker]
  );

  const getOrCreateRefs = useCallback(
    (remoteId: number, isExternal = false): AudioVideoRefs => {
      const key: TRefsKey = isExternal ? `external:${remoteId}` : remoteId;

      if (!audioVideoRefsMap.current.has(key)) {
        audioVideoRefsMap.current.set(key, {
          videoRef: { current: null },
          audioRef: { current: null },
          screenShareRef: { current: null },
          screenShareAudioRef: { current: null },
          externalAudioRef: { current: null },
          externalVideoRef: { current: null }
        });
      }

      return audioVideoRefsMap.current.get(key)!;
    },
    []
  );

  const {
    addExternalStreamTrack,
    removeExternalStreamTrack,
    removeExternalStream,
    clearExternalStreams,
    addRemoteUserStream,
    removeRemoteUserStream,
    clearRemoteUserStreamsForUser,
    clearRemoteUserStreams,
    externalStreams,
    remoteUserStreams
  } = useRemoteStreams();

  const {
    localAudioProducer,
    localVideoProducer,
    localAudioStream,
    localVideoStream,
    localScreenShareStream,
    localScreenShareAudioStream,
    localScreenShareProducer,
    localScreenShareAudioProducer,
    setLocalAudioStream,
    setLocalVideoStream,
    setLocalScreenShare,
    setLocalScreenShareAudio,
    clearLocalStreams
  } = useLocalStreams();

  const {
    producerTransport,
    consumerTransport,
    consumers,
    createProducerTransport,
    createConsumerTransport,
    consume,
    consumeExistingProducers,
    reconcileSending,
    reconcileReceiving,
    markProducerClosed,
    markUserLeft,
    isMediaHealthy,
    updateMediaHealth,
    cleanupTransports,
    setScreenPauseChoice,
    getConsumerCodec
  } = useTransports({
    addExternalStreamTrack,
    removeExternalStreamTrack,
    addRemoteUserStream,
    removeRemoteUserStream,
    setRemoteConsumerType,
    setRemoteStreamQualityLayers,
    setRemoteStreamPaused,
    setRemoteStreamUnplayable,
    clearRemoteConsumerMetadata,
    isStreamHidden,
    onVisibilityMissed: handleVisibilityMissed
  });

  const setStreamPaused = useCallback(
    async (remoteId: number, kind: TPausableStreamKind, paused: boolean) => {
      savePausedStreamToStorage(remoteId, kind, paused);
      if (kind === StreamKind.SCREEN) setScreenPauseChoice(remoteId, paused);

      const kinds: TPausableStreamKind[] = [kind];

      // screen audio shares the stored choice, but its consumer has to be paused separately
      if (
        kind === StreamKind.SCREEN &&
        consumers.current[remoteId]?.[StreamKind.SCREEN_AUDIO]
      ) {
        kinds.push(StreamKind.SCREEN_AUDIO);
      }

      const hidden = isStreamHidden(remoteId, kind);

      try {
        const trpc = getTRPCClient();

        await Promise.all(
          kinds.map((consumerKind) =>
            trpc.voice.setConsumerPaused.mutate({
              remoteId,
              kind: consumerKind,
              paused: paused || isStreamHidden(remoteId, consumerKind)
            })
          )
        );

        kinds.forEach((consumerKind) => {
          setRemoteStreamPaused(remoteId, consumerKind, paused);
        });

        if (isStreamHidden(remoteId, kind) !== hidden) {
          handleVisibilityMissed(remoteId, kind);
        }

        voiceLogger.info('consumer: paused changed', {
          remoteId,
          kind,
          paused
        });
      } catch (error) {
        voiceLogger.error('consumer: paused change failed', error, {
          remoteId,
          kind,
          paused
        });
      }
    },
    [
      consumers,
      setRemoteStreamPaused,
      isStreamHidden,
      handleVisibilityMissed,
      setScreenPauseChoice
    ]
  );

  const syncStreamVisibility = useMemo(
    () =>
      createConsumerVisibilitySync({
        isHidden: isStreamHidden,
        isActive: (remoteId, kind) =>
          !!consumers.current[remoteId]?.[kind] &&
          !remotePausedStreamsRef.current[
            getRemoteConsumerTypeKey(remoteId, kind)
          ],
        send: (remoteId, kind, paused) => {
          const trpc = getTRPCClient();

          return trpc.voice.setConsumerPaused.mutate({
            remoteId,
            kind,
            paused
          });
        },
        onError: (error) =>
          voiceLogger.error('consumer: visibility change failed', error)
      }),
    [consumers, isStreamHidden]
  );

  useLayoutEffect(() => {
    syncStreamVisibilityRef.current = syncStreamVisibility;
  }, [syncStreamVisibility]);

  const setStreamVisible = useCallback(
    (remoteId: number, kind: TPausableStreamKind, visible: boolean) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);
      const count = streamViewerCounts.current.get(key) ?? 0;
      const nextCount = Math.max(0, count + (visible ? 1 : -1));

      if (nextCount === 0) {
        streamViewerCounts.current.delete(key);
      } else {
        streamViewerCounts.current.set(key, nextCount);
      }

      if (count > 0 !== nextCount > 0) {
        void syncStreamVisibility(remoteId, kind);
      }
    },
    [syncStreamVisibility]
  );

  const {
    stats: transportStats,
    subscribe: subscribeToStats,
    startMonitoring,
    stopMonitoring,
    resetStats,
    setScreenShareProducer
  } = useTransportStats();
  const { startMicStream, cleanupMicProcessingResources, setPushToTalkHeld } =
    useMicrophoneCapture({
      devices,
      pushToTalk,
      ownVoiceState,
      producerTransport,
      localAudioProducer,
      setLocalAudioStream
    });

  const startWebcamStream = useCallback(async () => {
    let pendingStream: MediaStream | undefined;
    try {
      const transport = producerTransport.current;
      if (!transport || transport.closed)
        throw new Error('Voice transport unavailable');
      voiceLogger.info('webcam: starting');

      const hasSpecificWebcam =
        !!devices?.webcamId && devices.webcamId !== 'default';

      const webcamConstraints: MediaStreamConstraints = {
        video: {
          deviceId: hasSpecificWebcam ? { exact: devices.webcamId } : undefined,
          frameRate: devices.webcamFramerate,
          ...getResWidthHeight(devices?.webcamResolution)
        },
        audio: false
      };

      voiceLogger.info('webcam: requesting stream', {
        constraints: webcamConstraints
      });

      const stream =
        await navigator.mediaDevices.getUserMedia(webcamConstraints);
      pendingStream = stream;

      voiceLogger.info('webcam: stream obtained', {
        trackId: stream.getVideoTracks()[0]?.id,
        label: stream.getVideoTracks()[0]?.label
      });

      if (producerTransport.current !== transport || transport.closed) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error('Voice transport replaced');
      }

      const videoTrack = stream.getVideoTracks()[0];

      if (videoTrack) {
        voiceLogger.info('webcam: video track obtained', {
          trackId: videoTrack.id,
          readyState: videoTrack.readyState,
          settings: videoTrack.getSettings()
        });

        const webcamProducerOptions: ProducerOptions<TVideoProducerAppData> = {
          track: videoTrack,
          appData: {
            kind: StreamKind.VIDEO
          }
        };
        const createdWebcamProducer = await transport.produce(
          webcamProducerOptions
        );
        if (producerTransport.current !== transport || transport.closed) {
          createdWebcamProducer.close();
          stream.getTracks().forEach((track) => track.stop());
          throw new Error('Voice transport replaced');
        }
        localVideoProducer.current = createdWebcamProducer;
        setRtpPriority(createdWebcamProducer.rtpSender, 'low').catch(
          () => undefined
        );
        setLocalVideoStream(stream);
        pendingStream = undefined;
        createdWebcamProducer.on('transportclose', () => {
          if (localVideoProducer.current !== createdWebcamProducer) return;
          localVideoProducer.current = undefined;
          stream.getTracks().forEach((track) => track.stop());
          setLocalVideoStream(undefined);
          updateOwnVoiceState({ webcamEnabled: false });
          void getTRPCClient()
            .voice.updateState.mutate({ webcamEnabled: false })
            .catch(() => undefined);
        });

        voiceLogger.info('webcam: producer created', {
          producerId: localVideoProducer.current?.id
        });

        const webcamProducer = localVideoProducer.current;
        webcamProducer?.observer.on('close', async () => {
          if (
            !webcamProducer ||
            producerTransport.current !== transport ||
            localVideoProducer.current !== webcamProducer
          )
            return;
          voiceLogger.info('webcam: producer closed');

          const trpc = getTRPCClient();

          try {
            await trpc.voice.closeProducer.mutate({
              kind: StreamKind.VIDEO,
              producerId: webcamProducer.id
            });
          } catch (error) {
            voiceLogger.error(
              'webcam: closing producer on the server failed',
              error
            );
          }
        });

        videoTrack.onended = () => {
          if (localVideoProducer.current !== createdWebcamProducer) return;
          voiceLogger.warn('webcam: track ended, cleaning up');

          localVideoStream?.getVideoTracks().forEach((track) => {
            track.stop();
          });
          localVideoProducer.current?.close();

          setLocalVideoStream(undefined);
        };
      } else {
        throw new Error('Failed to obtain video track from webcam');
      }
    } catch (error) {
      pendingStream?.getTracks().forEach((track) => track.stop());
      voiceLogger.error('webcam: start failed', error);
      throw error;
    }
  }, [
    setLocalVideoStream,
    localVideoProducer,
    producerTransport,
    localVideoStream,
    devices.webcamId,
    devices.webcamFramerate,
    devices.webcamResolution
  ]);

  const screenShareCaptureRef = useRef<MediaStream | undefined>(undefined);
  const screenShareSwitchRef = useRef<
    ((sessionValid: () => boolean) => Promise<boolean>) | undefined
  >(undefined);
  const switchScreenShareStream = useCallback(
    async (sessionValid: () => boolean) =>
      (await screenShareSwitchRef.current?.(sessionValid)) ?? false,
    []
  );
  const screenShareRecoveryRef = useRef<
    ReturnType<typeof maintainScreenShare> | undefined
  >(undefined);
  const [leagueFollowActive, setLeagueFollowActive] = useState(false);
  const [localSourceLoss, setLocalSourceLoss] =
    useState<TSourceLossState | null>(null);
  const [nativeSourceLoss, setNativeSourceLoss] =
    useState<TNativeSourceLoss | null>(null);
  useEffect(() => {
    const desktop = getDesktopApi();
    const readSourceLoss = desktop?.getNativeSourceLoss;
    if (!ownVoiceState.nativeScreenShare || !readSourceLoss) {
      setNativeSourceLoss(null);
      return;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const state = await readSourceLoss();
        if (active) {
          setNativeSourceLoss((previous) => {
            if (
              previous?.captureId === state?.captureId &&
              previous?.deadline === state?.deadline &&
              previous?.leagueWaiting === state?.leagueWaiting &&
              previous?.requiresReselect === state?.requiresReselect
            )
              return previous;
            return state;
          });
        }
      } catch {
        if (active) setNativeSourceLoss(null);
      } finally {
        if (active) timer = setTimeout(poll, 250);
      }
    };
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [ownVoiceState.nativeScreenShare]);
  const sourceLoss = ownVoiceState.nativeScreenShare
    ? nativeSourceLoss
    : localSourceLoss;
  const actOnSourceLoss = useCallback(
    (action: 'wait' | 'stop') => {
      if (ownVoiceState.nativeScreenShare) {
        if (!nativeSourceLoss) return;
        const desktop = getDesktopApi();
        desktop
          ?.actOnNativeSourceLoss?.(nativeSourceLoss.captureId, action)
          .catch(() => undefined);
        return;
      }
      if (action === 'wait') screenShareRecoveryRef.current?.wait();
      else screenShareRecoveryRef.current?.stopNow();
    },
    [ownVoiceState.nativeScreenShare, nativeSourceLoss]
  );
  const disableLeagueFollow = useCallback(() => {
    screenShareRecoveryRef.current?.disableFollow();
    setLeagueFollowActive(false);
    const end = getDesktopApi()?.endLeagueCapture;
    if (end)
      void end().catch((error) =>
        voiceLogger.warn('screen: ending League follow failed', {
          error: String(error)
        })
      );
  }, []);
  const cancelScreenShareRecovery = useCallback(() => {
    disableLeagueFollow();
    const recovery = screenShareRecoveryRef.current;
    const capture = screenShareCaptureRef.current;
    screenShareRecoveryRef.current = undefined;
    setLocalSourceLoss(null);
    screenShareSwitchRef.current = undefined;
    screenShareCaptureRef.current = undefined;
    try {
      recovery?.();
    } finally {
      releaseCaptureResources({ streams: [capture] });
    }
  }, [disableLeagueFollow]);

  const stopWebcamStream = useCallback(() => {
    voiceLogger.info('webcam: stopping');

    localVideoStream?.getVideoTracks().forEach((track) => {
      voiceLogger.info('webcam: stopping track', { trackId: track.id });

      track.stop();
      localVideoStream.removeTrack(track);
    });

    localVideoProducer.current?.close();
    localVideoProducer.current = undefined;

    setLocalVideoStream(undefined);
  }, [localVideoStream, setLocalVideoStream, localVideoProducer]);

  const stopScreenShareStream = useCallback(() => {
    voiceLogger.info('screen: stopping');

    cancelScreenShareRecovery();
    stopDesktopSystemAudio();

    localScreenShareStream?.getTracks().forEach((track) => {
      voiceLogger.info('screen: stopping track', {
        trackId: track.id,
        kind: track.kind
      });

      track.stop();
      localScreenShareStream.removeTrack(track);
    });

    localScreenShareProducer.current?.close();
    localScreenShareProducer.current = undefined;

    localScreenShareAudioProducer.current?.close();
    localScreenShareAudioProducer.current = undefined;

    setScreenShareProducer(null);
    setLocalScreenShare(undefined);
    setLocalScreenShareAudio(undefined);
  }, [
    cancelScreenShareRecovery,
    localScreenShareStream,
    setLocalScreenShare,
    setLocalScreenShareAudio,
    localScreenShareProducer,
    localScreenShareAudioProducer,
    setScreenShareProducer
  ]);

  const stopClosedOwnStream = useCallback(
    (kind: StreamKind, producerId: string) => {
      if (
        kind === StreamKind.VIDEO &&
        localVideoProducer.current?.id === producerId
      ) {
        voiceLogger.info('webcam: producer closed by the server');

        stopWebcamStream();
        updateOwnVoiceState({ webcamEnabled: false });
        playSound(SoundType.OWN_USER_STOPPED_WEBCAM);

        return;
      }

      if (
        kind === StreamKind.SCREEN &&
        localScreenShareProducer.current?.id === producerId
      ) {
        voiceLogger.info('screen: producer closed by the server');

        stopScreenShareStream();
        updateOwnVoiceState({ sharingScreen: false });
        playSound(SoundType.OWN_USER_STOPPED_SCREENSHARE);
      }
    },
    [
      localVideoProducer,
      localScreenShareProducer,
      stopWebcamStream,
      stopScreenShareStream
    ]
  );

  const stopClosedOwnStreamRef = useRef(stopClosedOwnStream);

  useEffect(() => {
    stopClosedOwnStreamRef.current = stopClosedOwnStream;
  }, [stopClosedOwnStream]);

  const startScreenShareStream = useCallback(
    async (options?: TScreenShareOptions) => {
      const transport = producerTransport.current;
      let pendingCapture: MediaStream | undefined;
      try {
        const quickTarget = options?.quickTarget;
        const quickPickerTicket = options?.quickPickerTicket;
        const sessionValid = () => options?.voiceSessionValid?.() ?? true;
        if (!sessionValid())
          throw new Error('Screen share voice session changed');
        // Never log a local capture ticket or window identity.
        voiceLogger.info('screen: starting', { quick: !!quickTarget });
        const screenSettings = options?.settings ?? devices;
        const wantsSystemAudio =
          (!quickTarget || quickTarget.applicationAudio === true) &&
          (options?.systemAudio ?? screenSettings.shareSystemAudio);
        const desktopApi = getDesktopApi();
        let canFollowLeague = quickTarget?.followLeague ?? false;
        if (!quickTarget) {
          try {
            canFollowLeague =
              (await desktopApi?.prepareLeagueCapture?.()) ?? false;
          } catch (error) {
            voiceLogger.warn('screen: League follow unavailable', {
              error: String(error)
            });
          }
        }
        const canRestrictOwnAudio = getRestrictOwnAudioSupport();
        const canSuppressLocalAudioPlayback =
          getSuppressLocalAudioPlaybackSupport();

        const captureLimits = {
          ...getResWidthHeight(screenSettings.screenResolution),
          frameRate: screenSettings.screenFramerate
        };

        const displayMediaConstraints: MediaStreamConstraints = {
          ...getDisplayAudioHints(wantsSystemAudio, !!desktopApi),
          video: {
            ...captureLimits,
            // @ts-expect-error - display capture only, not in MediaTrackConstraints
            cursor: screenSettings.screenCursor
          },
          audio: wantsSystemAudio && {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 2,
            sampleRate: 48000,
            // @ts-expect-error - experimental, not in types yet
            suppressLocalAudioPlayback: canSuppressLocalAudioPlayback
              ? (screenSettings.suppressLocalAudioPlayback ?? false)
              : undefined,
            restrictOwnAudio: canRestrictOwnAudio
              ? (screenSettings.restrictOwnAudio ?? false)
              : undefined
          }
        };

        voiceLogger.info('screen: requesting display media', {
          constraints: displayMediaConstraints
        });

        if (!sessionValid())
          throw new Error('Screen share voice session changed');
        if (
          quickPickerTicket &&
          (!(await desktopApi?.verifyQuickStream?.(
            quickPickerTicket,
            'before'
          )) ||
            !sessionValid())
        ) {
          throw new DOMException(
            'Quick Stream authorization expired',
            'NotAllowedError'
          );
        }
        const stream = quickTarget
          ? await (async () => {
              if (
                !desktopApi?.verifyQuickStream ||
                !transport ||
                transport.closed ||
                producerTransport.current !== transport ||
                !(await desktopApi.verifyQuickStream(
                  quickTarget.ticket,
                  'before'
                ))
              ) {
                throw new DOMException(
                  'Quick Stream authorization expired',
                  'NotAllowedError'
                );
              }
              if (
                !sessionValid() ||
                producerTransport.current !== transport ||
                transport.closed
              )
                throw new Error('Voice session changed');
              const track = await captureLeagueWindow(
                quickTarget.sourceId,
                screenSettings
              );
              try {
                if (
                  track.readyState !== 'live' ||
                  !(await desktopApi.verifyQuickStream(
                    quickTarget.ticket,
                    'after'
                  ))
                ) {
                  throw new DOMException(
                    'Quick Stream source changed',
                    'NotAllowedError'
                  );
                }
                return new MediaStream([track]);
              } catch (error) {
                track.stop();
                throw error;
              }
            })()
          : await navigator.mediaDevices.getDisplayMedia(
              displayMediaConstraints
            );
        pendingCapture = stream;
        if (
          !sessionValid() ||
          !transport ||
          transport.closed ||
          producerTransport.current !== transport
        ) {
          releaseCaptureResources({ streams: [stream] });
          throw new Error('Voice session changed while selecting capture');
        }
        screenShareCaptureRef.current = stream;
        filterDisplayAudio(stream, wantsSystemAudio, !!desktopApi);

        if (
          desktopApi &&
          wantsSystemAudio &&
          stream.getAudioTracks().length === 0
        ) {
          const systemAudioTrack = await getDesktopSystemAudioTrack();

          if (systemAudioTrack) {
            if (screenShareCaptureRef.current !== stream) {
              systemAudioTrack.stop();
              throw new Error('Screen share cancelled');
            }
            stream.addTrack(systemAudioTrack);
          }
        }

        voiceLogger.info('screen: stream obtained', {
          videoTrackId: stream.getVideoTracks()[0]?.id,
          hasAudio: stream.getAudioTracks().length > 0
        });

        const videoTrack = stream.getVideoTracks()[0];
        const audioTrack = stream.getAudioTracks()[0];
        const trackSettings = videoTrack?.getSettings();
        recordBrowserDiagnostic('info', 'screen: capture audio scope', {
          requestedAudio: wantsSystemAudio,
          audioAvailable: !!audioTrack,
          settings: trackSettings
        });

        if (videoTrack) {
          const capture = await limitScreenCapture(videoTrack, captureLimits);
          if (
            screenShareCaptureRef.current !== stream ||
            producerTransport.current !== transport ||
            transport.closed ||
            videoTrack.readyState !== 'live'
          ) {
            releaseCaptureResources({ streams: [stream] });
            throw new Error('Screen share cancelled');
          }
          voiceLogger.info('screen: capture limits', capture);
          setLocalScreenShare(stream);

          videoTrack.contentHint = screenSettings.screenContentHint;

          let preferredCodec: RtpCodecCapability | undefined;

          if (screenSettings.screenCodec) {
            preferredCodec = getPreferredScreenCodec(
              sendRtpCapabilities.current,
              screenSettings.screenCodec
            );

            if (preferredCodec) {
              voiceLogger.info('screen: using preferred codec', {
                codec: preferredCodec.mimeType,
                parameters: preferredCodec.parameters
              });
            }

            const profileLevelId = String(
              preferredCodec?.parameters?.['profile-level-id'] ?? ''
            );
            const unavailable =
              screenSettings.screenCodec !== VideoCodec.AUTO &&
              (!preferredCodec ||
                (screenSettings.screenCodec === VideoCodec.H264_HIGH &&
                  !/^64/i.test(profileLevelId)));

            if (unavailable) {
              voiceLogger.warn(
                'screen: requested codec unavailable, using fallback',
                {
                  requested: screenSettings.screenCodec,
                  selected: preferredCodec?.mimeType,
                  profileLevelId
                }
              );
              toast.warning(
                t('settings:screenCodecFallback', {
                  defaultValue:
                    'The requested codec or H.264 High profile is unavailable. A compatible fallback will be used.'
                })
              );
            }
          }

          const maxBitrateKbps = clampStreamBitrate(
            screenSettings.screenBitrate ?? DEFAULT_BITRATE,
            store.getState().server.publicSettings?.webRtcMaxBitrate
          );
          const screenShareProducerOptions: ProducerOptions<TVideoProducerAppData> =
            {
              track: videoTrack,
              stopTracks: false,
              codec: preferredCodec,
              encodings: [
                {
                  maxBitrate: maxBitrateKbps * 1000,
                  maxFramerate: screenSettings.screenFramerate
                }
              ],
              codecOptions: {
                videoGoogleStartBitrate: Math.min(2000, maxBitrateKbps),
                videoGoogleMaxBitrate: maxBitrateKbps,
                videoGoogleMinBitrate: Math.min(200, maxBitrateKbps)
              },
              appData: {
                kind: StreamKind.SCREEN
              }
            };
          const createdVideoProducer = await transport.produce(
            screenShareProducerOptions
          );
          if (
            transport.closed ||
            producerTransport.current !== transport ||
            screenShareCaptureRef.current !== stream ||
            !sessionValid()
          ) {
            createdVideoProducer.close();
            throw new Error('Screen share cancelled');
          }
          localScreenShareProducer.current = createdVideoProducer;
          createdVideoProducer.on('transportclose', () => {
            if (localScreenShareProducer.current !== createdVideoProducer)
              return;
            stopScreenShareStream();
            updateOwnVoiceState({ sharingScreen: false });
            void getTRPCClient()
              .voice.updateState.mutate({ sharingScreen: false })
              .catch(() => undefined);
          });
          monitorVideoDiagnostics(createdVideoProducer, 'sender');

          voiceLogger.info('screen: producer created', {
            producerId: localScreenShareProducer.current?.id
          });

          const { screenDegradationPreference } = screenSettings;
          const screenRtpSender = localScreenShareProducer.current?.rtpSender;

          if (
            screenRtpSender &&
            screenDegradationPreference !== ScreenDegradationPreference.AUTO
          ) {
            try {
              const parameters = screenRtpSender.getParameters();

              await screenRtpSender.setParameters({
                ...parameters,
                degradationPreference: screenDegradationPreference
              });
            } catch (error) {
              // firefox and safari reject or ignore it, the browser default then applies
              voiceLogger.warn('screen: degradation preference not applied', {
                preference: screenDegradationPreference,
                error: getErrorMessage(error)
              });
            }
          }

          setScreenShareProducer(localScreenShareProducer.current);

          const adaptiveProducer = localScreenShareProducer.current;
          if (adaptiveProducer) {
            const isCurrent = () =>
              !adaptiveProducer.closed &&
              localScreenShareProducer.current === adaptiveProducer &&
              screenShareCaptureRef.current === stream;
            const startAdaptive = () => {
              if (!isCurrent()) return;
              const stopAdaptive = startAdaptiveScreenShare({
                sender: adaptiveProducer.rtpSender,
                contentHint: screenSettings.screenContentHint,
                isCurrent,
                onChange: (step, cap) => {
                  voiceLogger.info('screen: adaptive CPU quality', {
                    step,
                    cap,
                    contentHint: screenSettings.screenContentHint
                  });
                },
                onBudgetChange: (bps) =>
                  voiceLogger.info('screen: upload budget', { bps }),
                onError: (error) => {
                  voiceLogger.warn('screen: adaptive quality unavailable', {
                    error: String(error)
                  });
                }
              });
              adaptiveProducer.observer.on('close', stopAdaptive);
            };
            const prioritize = setRtpPriority(
              adaptiveProducer.rtpSender,
              'low'
            );
            // an explicit choice in the settings wins over the motion default
            if (
              screenSettings.screenContentHint === 'motion' &&
              screenDegradationPreference === ScreenDegradationPreference.AUTO
            ) {
              // Serialize the initial priority and frame-rate settings with the adaptive writer.
              prioritize
                .then(() =>
                  preferScreenShareFrameRate(
                    adaptiveProducer.rtpSender,
                    screenSettings.screenContentHint
                  )
                )
                .then((applied) => {
                  voiceLogger.info('screen: motion framerate preference', {
                    applied
                  });
                })
                .catch(() => {
                  voiceLogger.warn(
                    'screen: motion framerate preference unavailable'
                  );
                })
                .then(startAdaptive);
            } else {
              prioritize.then(startAdaptive).catch(() => undefined);
            }
          }

          localScreenShareProducer.current?.observer.on('close', async () => {
            if (
              producerTransport.current !== transport ||
              localScreenShareProducer.current !== createdVideoProducer
            )
              return;
            voiceLogger.info('screen: producer closed');

            try {
              const trpc = getTRPCClient();
              await trpc.voice.closeProducer.mutate({
                kind: StreamKind.SCREEN,
                producerId: createdVideoProducer.id
              });
            } catch (error) {
              voiceLogger.error(
                'screen: closing producer on the server failed',
                error
              );
            }
          });

          const attachAudioTrack = async (
            audioTrack: MediaStreamTrack,
            valid = sessionValid
          ) => {
            voiceLogger.info('screen audio: audio track obtained', {
              trackId: audioTrack.id,
              settings: audioTrack.getSettings()
            });

            const existing = localScreenShareAudioProducer.current;
            if (existing && !existing.closed) {
              await existing.replaceTrack({ track: audioTrack });
              if (
                screenShareCaptureRef.current !== stream ||
                existing.closed ||
                producerTransport.current !== transport ||
                !valid()
              )
                throw new Error('Screen share cancelled');
              setLocalScreenShareAudio(new MediaStream([audioTrack]));
              audioTrack.onended = () => {
                if (
                  localScreenShareAudioProducer.current !== existing ||
                  existing.track !== audioTrack
                )
                  return;
                setLocalScreenShareAudio(undefined);
                void existing
                  .replaceTrack({ track: null })
                  .catch(() => undefined);
              };
              return;
            }
            const createdAudioProducer = await transport.produce({
              track: audioTrack,
              codecOptions: {
                opusStereo: true,
                opusFec: true,
                opusDtx: false,
                opusMaxPlaybackRate: 48000,
                opusMaxAverageBitrate: screenSettings.screenAudioBitrate * 1000
              },
              appData: { kind: StreamKind.SCREEN_AUDIO }
            });
            if (
              transport.closed ||
              producerTransport.current !== transport ||
              screenShareCaptureRef.current !== stream ||
              !valid()
            ) {
              createdAudioProducer.close();
              throw new Error('Screen share cancelled');
            }
            localScreenShareAudioProducer.current = createdAudioProducer;
            setRtpPriority(createdAudioProducer.rtpSender, 'medium').catch(
              () => undefined
            );

            voiceLogger.info('screen audio: producer created', {
              producerId: localScreenShareAudioProducer.current?.id
            });

            setLocalScreenShareAudio(new MediaStream([audioTrack]));

            localScreenShareAudioProducer.current?.observer.on(
              'close',
              async () => {
                if (
                  producerTransport.current !== transport ||
                  localScreenShareAudioProducer.current !== createdAudioProducer
                )
                  return;
                voiceLogger.info('screen audio: producer closed');

                try {
                  const trpc = getTRPCClient();
                  await trpc.voice.closeProducer.mutate({
                    kind: StreamKind.SCREEN_AUDIO,
                    producerId: createdAudioProducer.id
                  });
                } catch (error) {
                  voiceLogger.error(
                    'screen audio: closing producer on the server failed',
                    error
                  );
                }
              }
            );

            audioTrack.onended = () => {
              if (
                producerTransport.current !== transport ||
                localScreenShareAudioProducer.current !==
                  createdAudioProducer ||
                createdAudioProducer.track !== audioTrack
              )
                return;
              setLocalScreenShareAudio(undefined);
              void createdAudioProducer
                .replaceTrack({ track: null })
                .catch(() => undefined);
            };
          };
          if (audioTrack) await attachAudioTrack(audioTrack);

          const producer = localScreenShareProducer.current;
          if (
            !producer ||
            producer.closed ||
            screenShareCaptureRef.current !== stream
          ) {
            throw new Error('Screen share cancelled');
          }
          const bindRecovery = (track: MediaStreamTrack, follow: boolean) =>
            maintainScreenShare({
              track,
              audioTracks: stream.getAudioTracks(),
              getTarget: follow
                ? desktopApi?.getLeagueCaptureTarget
                : undefined,
              onLossChanged: (state) => {
                if (screenShareCaptureRef.current === stream)
                  setLocalSourceLoss(state);
              },
              onFollowChanged: (active) => {
                if (screenShareCaptureRef.current === stream) {
                  setLeagueFollowActive(active);
                }
              },
              capture: (id) => captureLeagueWindow(id, screenSettings),
              replace: async (track) => {
                if (
                  screenShareCaptureRef.current !== stream ||
                  producer.closed
                ) {
                  throw new Error('Screen share cancelled');
                }
                const oldAudio = stream.getAudioTracks();
                const enabled = oldAudio.map((audio) => audio.enabled);
                oldAudio.forEach((audio) => {
                  audio.enabled = false;
                });
                try {
                  await producer.replaceTrack({ track });
                } catch (error) {
                  oldAudio.forEach((audio, index) => {
                    audio.enabled = enabled[index]!;
                  });
                  throw error;
                }
                // Chromium cannot retarget an acquired application loopback without
                // a new authorized picker. Never leave lobby/system audio on a new game.
                for (const audio of oldAudio) {
                  stream.removeTrack(audio);
                  audio.stop();
                }
                if (oldAudio.length) {
                  setLocalScreenShareAudio(undefined);
                  stopDesktopSystemAudio();
                }
              },
              onTrackChanged: (previous, next) => {
                stream.removeTrack(previous);
                stream.addTrack(next);
                setLocalScreenShare(new MediaStream(stream.getTracks()));
                voiceLogger.info('screen: League source changed', {
                  trackId: next.id,
                  settings: next.getSettings()
                });
              },
              onExpired: async () => {
                if (
                  screenShareCaptureRef.current !== stream ||
                  localScreenShareProducer.current !== producer
                )
                  return;
                voiceLogger.info('screen: source recovery expired');
                stopScreenShareStream();
                updateOwnVoiceState({ sharingScreen: false });
                playSound(SoundType.OWN_USER_STOPPED_SCREENSHARE);
                try {
                  const trpc = getTRPCClient();
                  await trpc.voice.updateState.mutate({ sharingScreen: false });
                } catch (error) {
                  voiceLogger.error(
                    'screen: updating state after source loss failed',
                    error
                  );
                }
              },
              onError: (error) =>
                voiceLogger.warn('screen: League source recovery failed', {
                  error: String(error)
                })
            });
          screenShareRecoveryRef.current = bindRecovery(
            videoTrack,
            canFollowLeague
          );

          screenShareSwitchRef.current = async (voiceSessionValid) => {
            const isCurrent = () =>
              voiceSessionValid() &&
              screenShareCaptureRef.current === stream &&
              producerTransport.current === transport &&
              localScreenShareProducer.current === producer &&
              !producer.closed;
            if (!isCurrent()) return false;
            if (
              desktopApi?.prepareSourceSwitch &&
              !(await desktopApi.prepareSourceSwitch())
            )
              return false;
            if (!isCurrent()) return false;
            const switchStarted = Date.now();
            recordBrowserDiagnostic('info', 'screen: switch requested', {
              producerId: producer.id
            });
            let candidate: MediaStream | undefined;
            let resume: (() => void) | undefined;
            let committed = false;
            let oldAudio: MediaStreamTrack[] = [];
            let oldAudioEnabled: boolean[] = [];
            try {
              candidate = await navigator.mediaDevices.getDisplayMedia(
                displayMediaConstraints
              );
              filterDisplayAudio(candidate, wantsSystemAudio, !!desktopApi);
              recordBrowserDiagnostic('info', 'screen: capture audio scope', {
                producerId: producer.id,
                requestedAudio: wantsSystemAudio,
                audioAvailable: candidate.getAudioTracks().length > 0,
                settings: candidate.getVideoTracks()[0]?.getSettings()
              });
              const nextTrack = candidate.getVideoTracks()[0];
              if (!nextTrack || !isCurrent()) return false;
              await limitScreenCapture(nextTrack, captureLimits);
              nextTrack.contentHint = screenSettings.screenContentHint;
              if (!isCurrent() || nextTrack.readyState !== 'live') return false;
              resume = await screenShareRecoveryRef.current?.suspend();
              if (!isCurrent() || nextTrack.readyState !== 'live') return false;
              const oldVideo = stream.getVideoTracks()[0];
              if (!oldVideo) return false;
              oldAudio = stream.getAudioTracks();
              oldAudioEnabled = oldAudio.map((audio) => audio.enabled);
              // Do not transmit old audio across the video replacement.
              oldAudio.forEach((audio) => {
                audio.enabled = false;
              });
              await producer.replaceTrack({ track: nextTrack });
              if (!isCurrent()) return false;
              if (
                (nextTrack.readyState as string) !== 'live' &&
                oldVideo.readyState === 'live'
              ) {
                await producer.replaceTrack({ track: oldVideo });
                return false;
              }
              // The producer and MediaStream identity stay unchanged for viewers
              // and the adaptive quality controller. Only the tracks change.
              committed = true;
              screenShareRecoveryRef.current?.();
              disableLeagueFollow();
              stream.removeTrack(oldVideo);
              oldVideo.stop();
              stream.addTrack(nextTrack);
              candidate.removeTrack(nextTrack);
              for (const audio of oldAudio) {
                audio.onended = null;
                stream.removeTrack(audio);
                audio.stop();
              }
              setLocalScreenShareAudio(undefined);
              setLocalScreenShare(new MediaStream(stream.getTracks()));
              // Rebind loss handling now, before asynchronous audio acquisition.
              screenShareRecoveryRef.current = bindRecovery(nextTrack, false);
              let nextAudio = candidate
                .getAudioTracks()
                .find((track) => track.readyState === 'live');
              try {
                if (!nextAudio && wantsSystemAudio && desktopApi && isCurrent())
                  nextAudio = await getDesktopSystemAudioTrack();
                else stopDesktopSystemAudio();
                if (nextAudio && isCurrent()) {
                  stream.addTrack(nextAudio);
                  await attachAudioTrack(nextAudio, isCurrent);
                  candidate.removeTrack(nextAudio);
                } else {
                  nextAudio?.stop();
                  const audioProducer = localScreenShareAudioProducer.current;
                  if (audioProducer && !audioProducer.closed && isCurrent())
                    await audioProducer.replaceTrack({ track: null });
                  if (isCurrent()) {
                    stopDesktopSystemAudio();
                    if (wantsSystemAudio)
                      voiceLogger.info(
                        'screen: switched without an audio track'
                      );
                  }
                }
              } catch (error) {
                if (nextAudio) {
                  stream.removeTrack(nextAudio);
                  nextAudio.stop();
                }
                if (isCurrent()) {
                  setLocalScreenShareAudio(undefined);
                  stopDesktopSystemAudio();
                  voiceLogger.warn('screen: switched without audio', {
                    error: String(error)
                  });
                }
              }
              if (isCurrent()) {
                // Capture audio tracks for the new source-loss watcher.
                screenShareRecoveryRef.current?.();
                screenShareRecoveryRef.current = bindRecovery(nextTrack, false);
                setLocalScreenShare(new MediaStream(stream.getTracks()));
              }
              return true;
            } catch (error) {
              if (
                error instanceof DOMException &&
                error.name === 'NotAllowedError'
              )
                return false;
              recordBrowserDiagnostic('error', 'screen: switch failed', {
                producerId: producer.id,
                errorName: error instanceof Error ? error.name : undefined
              });
              throw error;
            } finally {
              if (!committed) {
                if (isCurrent())
                  oldAudio.forEach((audio, index) => {
                    if (audio.readyState === 'live')
                      audio.enabled = oldAudioEnabled[index]!;
                  });
                resume?.();
              }
              candidate?.getTracks().forEach((track) => track.stop());
              recordBrowserDiagnostic('info', 'screen: switch finished', {
                producerId: producer.id,
                committed,
                elapsedMs: Date.now() - switchStarted
              });
            }
          };

          return videoTrack;
        } else {
          throw new Error('No video track obtained for screen share');
        }
      } catch (error) {
        // A late failure from a retired transport must not tear down the new call.
        if (
          producerTransport.current !== transport ||
          (pendingCapture &&
            screenShareCaptureRef.current &&
            screenShareCaptureRef.current !== pendingCapture)
        ) {
          releaseCaptureResources({ streams: [pendingCapture] });
          throw error;
        }
        cancelScreenShareRecovery();
        stopDesktopSystemAudio();

        localScreenShareAudioProducer.current?.close();
        localScreenShareAudioProducer.current = undefined;
        localScreenShareProducer.current?.close();
        localScreenShareProducer.current = undefined;

        setScreenShareProducer(null);
        setLocalScreenShare(undefined);
        setLocalScreenShareAudio(undefined);
        voiceLogger.error('screen: start failed', error);
        throw error;
      }
    },
    [
      cancelScreenShareRecovery,
      disableLeagueFollow,
      t,
      stopScreenShareStream,
      setLocalScreenShare,
      setLocalScreenShareAudio,
      localScreenShareProducer,
      localScreenShareAudioProducer,
      producerTransport,
      setScreenShareProducer,
      devices
    ]
  );

  const cleanup = useCallback(() => {
    voiceLogger.info('session: cleanup');
    void getDesktopApi()
      ?.cancelQuickStream?.()
      .catch(() => undefined);

    stopMonitoring();
    resetStats();
    cleanupMicProcessingResources();
    cancelScreenShareRecovery();
    stopDesktopSystemAudio();
    clearLocalStreams();
    clearRemoteUserStreams();
    clearExternalStreams();
    cleanupTransports();
    deviceRtpCapabilities.current = null;
    sendRtpCapabilities.current = null;

    setConnectionStatus(ConnectionStatus.DISCONNECTED);
  }, [
    stopMonitoring,
    resetStats,
    cleanupMicProcessingResources,
    cancelScreenShareRecovery,
    clearLocalStreams,
    clearRemoteUserStreams,
    clearExternalStreams,
    cleanupTransports
  ]);

  const reportMicrophoneFailure = useCallback(() => {
    updateOwnVoiceState({ micMuted: true });
    void getTRPCClient()
      .voice.updateState.mutate({ micMuted: true })
      .catch(() => undefined);
    toast.error(t('failedUpdateMicrophoneState'));
  }, [t]);

  const init = useCallback(
    async (
      incomingRouterRtpCapabilities: RtpCapabilities,
      channelId: number
    ) => {
      voiceLogger.info('session: initializing', {
        channelId,
        routerCodecs: incomingRouterRtpCapabilities.codecs?.length ?? 0
      });

      cleanup();
      // a replacement transport starts without any of the previous video producers.
      updateOwnVoiceState({
        webcamEnabled: false,
        sharingScreen: false,
        nativeScreenShare: false
      });

      try {
        setLoading(true);
        setConnectionStatus(ConnectionStatus.CONNECTING);

        routerRtpCapabilities.current = incomingRouterRtpCapabilities;

        // loaded on the first join, most sessions never open a call
        const { Device: MediasoupDevice } = await import('mediasoup-client');
        const device = new MediasoupDevice();

        await device.load({
          routerRtpCapabilities: incomingRouterRtpCapabilities
        });

        const loadedDevice = device as Device & {
          rtpCapabilities?: RtpCapabilities;
          recvRtpCapabilities?: RtpCapabilities;
        };

        const recvRtpCapabilities =
          loadedDevice.recvRtpCapabilities ?? loadedDevice.rtpCapabilities;

        if (!recvRtpCapabilities) {
          throw new Error('Failed to load device RTP capabilities');
        }

        sendRtpCapabilities.current = device.sendRtpCapabilities;

        await createProducerTransport(device);
        // a failed receive transport is rebuilt once the session is active
        await createConsumerTransport(device).catch((error) =>
          voiceLogger.error('consumer transport: create failed', error)
        );

        // start the microphone before consuming so firefox has an active
        // getUserMedia capture when the recv transport gathers candidates
        const joiningTransport = producerTransport.current;
        const microphoneStarted = await startMicStream();
        if (
          producerTransport.current !== joiningTransport ||
          joiningTransport?.closed
        )
          return;
        if (!microphoneStarted) reportMicrophoneFailure();

        deviceRtpCapabilities.current = recvRtpCapabilities;

        await consumeExistingProducers(recvRtpCapabilities);

        startMonitoring(producerTransport.current, consumerTransport.current);
        updateMediaHealth();
        setConnectionStatus(ConnectionStatus.CONNECTED);
        setLoading(false);
        playSound(SoundType.OWN_USER_JOINED_VOICE_CHANNEL);
      } catch (error) {
        voiceLogger.error('session: init failed', error, { channelId });
        cleanup();

        setConnectionStatus(ConnectionStatus.FAILED);
        setLoading(false);

        throw error;
      }
    },
    [
      reportMicrophoneFailure,
      updateMediaHealth,
      cleanup,
      createProducerTransport,
      createConsumerTransport,
      consumeExistingProducers,
      startMicStream,
      startMonitoring,
      producerTransport,
      consumerTransport
    ]
  );

  const getScreenShareIdentity = useCallback(
    () => screenShareCaptureRef.current,
    []
  );
  const getVoiceSessionIdentity = useCallback(() => {
    const transport = producerTransport.current;
    return transport && !transport.closed ? transport : undefined;
  }, [producerTransport]);
  const {
    toggleMic,
    toggleSound,
    toggleWebcam,
    toggleScreenShare,
    switchScreenShare,
    toggleQuickStream
  } = useVoiceControls({
    startMicStream,
    localAudioStream,
    startWebcamStream,
    stopWebcamStream,
    startScreenShareStream,
    switchScreenShareStream,
    stopScreenShareStream,
    getScreenShareIdentity,
    getVoiceSessionIdentity
  });

  const join = useJoinVoice(init);

  useVoiceHotkeys({
    toggleMic,
    toggleSound,
    toggleQuickStream,
    setPushToTalkHeld
  });
  useVoiceSessionRecovery({ init, cleanup });

  const setMicMutedForBridge = useCallback(
    async (muted: boolean) => {
      if (ownVoiceState.micMuted === muted) return;
      await toggleMic();
    },
    [ownVoiceState.micMuted, toggleMic]
  );

  const setSoundMutedForBridge = useCallback(
    async (muted: boolean) => {
      if (ownVoiceState.soundMuted === muted) return;
      await toggleSound();
    },
    [ownVoiceState.soundMuted, toggleSound]
  );

  useEffect(() => {
    setVoiceControlsBridge({
      join,
      setMicMuted: setMicMutedForBridge,
      setSoundMuted: setSoundMutedForBridge
    });

    return () => {
      clearVoiceControlsBridge();
    };
  }, [join, setMicMutedForBridge, setSoundMutedForBridge]);

  useVoiceEvents({
    consume,
    removeRemoteUserStream,
    removeExternalStreamTrack,
    removeExternalStream,
    setRemoteStreamUnplayable,
    clearRemoteUserStreamsForUser,
    stopClosedOwnStreamRef,
    markProducerClosed,
    markUserLeft,
    rtpCapabilitiesRef: deviceRtpCapabilities,
    isVoiceSessionActive:
      connectionStatus === ConnectionStatus.CONNECTING ||
      connectionStatus === ConnectionStatus.CONNECTED
  });

  // independent of the stats popover, including while watching native OBS.
  useEffect(() => {
    if (connectionStatus !== ConnectionStatus.CONNECTED) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let send = producerTransport.current;
    let recv = consumerTransport.current;
    let tx = createPacketHealth('send');
    let rx = createPacketHealth('recv');
    const sample = async () => {
      if (cancelled) return;
      if (send !== producerTransport.current) {
        send = producerTransport.current;
        tx = createPacketHealth('send');
      }
      if (recv !== consumerTransport.current) {
        recv = consumerTransport.current;
        rx = createPacketHealth('recv');
      }
      await Promise.all(
        (
          [
            ['send', send, tx],
            ['recv', recv, rx]
          ] as const
        ).map(async ([direction, transport, monitor]) => {
          if (!transport || transport.closed) return;
          try {
            const report = await readMediaStats(transport);
            if (
              cancelled ||
              transport.closed ||
              transport !==
                (direction === 'send'
                  ? producerTransport.current
                  : consumerTransport.current)
            )
              return;
            for (const { degraded, data } of monitor.observe(
              report.values(),
              performance.now()
            )) {
              if (degraded) voiceLogger.warn('voice packet health', data);
              else voiceLogger.info('voice packet health', data);
            }
          } catch {
            /* transient stats failure, retry next interval */
          }
        })
      );
      if (!cancelled) timer = setTimeout(sample, 2500);
    };
    sample().catch(() => undefined);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    connectionStatus,
    currentVoiceChannelId,
    producerTransport,
    consumerTransport
  ]);

  useEffect(() => {
    if (connectionStatus !== ConnectionStatus.CONNECTED) return;
    let cancelled = false;
    let pending = false;
    const reconcile = async () => {
      if (pending) return;
      pending = true;
      const send = producerTransport.current;
      const receive = consumerTransport.current;
      const steps = await Promise.allSettled([
        reconcileSending().then(async (rebuilt) => {
          if (!rebuilt || cancelled) return;
          const transport = producerTransport.current;
          if (
            !(await startMicStream()) &&
            !cancelled &&
            transport &&
            !transport.closed &&
            transport === producerTransport.current
          )
            reportMicrophoneFailure();
        }),
        deviceRtpCapabilities.current
          ? reconcileReceiving(deviceRtpCapabilities.current)
          : undefined
      ]);
      pending = false;
      if (cancelled) return;
      if (steps.some(({ status }) => status === 'rejected'))
        voiceLogger.warn('session: media reconciliation unavailable');
      if (
        send !== producerTransport.current ||
        receive !== consumerTransport.current
      )
        startMonitoring(producerTransport.current, consumerTransport.current);
    };
    const timer = setInterval(reconcile, MEDIA_RECONCILE_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    connectionStatus,
    currentVoiceChannelId,
    producerTransport,
    consumerTransport,
    reconcileSending,
    reconcileReceiving,
    startMicStream,
    reportMicrophoneFailure,
    startMonitoring
  ]);

  // The session outlives its media path. Show when nobody can actually be heard.
  const shownConnectionStatus =
    connectionStatus === ConnectionStatus.CONNECTED && !isMediaHealthy
      ? ConnectionStatus.CONNECTING
      : connectionStatus;

  const previousConnectionStatus = useRef(connectionStatus);

  useEffect(() => {
    if (previousConnectionStatus.current === connectionStatus) return;

    voiceLogger.info('session: connection status changed', {
      from: previousConnectionStatus.current,
      to: connectionStatus
    });

    previousConnectionStatus.current = connectionStatus;
  }, [connectionStatus]);

  useEffect(() => {
    const remoteStreams = Object.values(remoteUserStreams).flatMap(
      ({ [StreamKind.VIDEO]: video, [StreamKind.SCREEN]: screen }) => [
        video,
        screen
      ]
    );

    const externalVideoStreams = Object.values(externalStreams).map(
      ({ videoStream }) => videoStream
    );

    releaseStalePictureInPicture([
      localVideoStream,
      localScreenShareStream,
      ...remoteStreams,
      ...externalVideoStreams
    ]);
  }, [
    remoteUserStreams,
    externalStreams,
    localVideoStream,
    localScreenShareStream
  ]);

  const getVoiceDebugSource = useCallback(
    () => ({
      producerTransport: producerTransport.current,
      consumerTransport: consumerTransport.current,
      producers: [
        { kind: StreamKind.AUDIO, producer: localAudioProducer.current },
        { kind: StreamKind.VIDEO, producer: localVideoProducer.current },
        { kind: StreamKind.SCREEN, producer: localScreenShareProducer.current },
        {
          kind: StreamKind.SCREEN_AUDIO,
          producer: localScreenShareAudioProducer.current
        }
      ],
      consumers: Object.entries(consumers.current).flatMap(
        ([remoteId, byKind]) =>
          Object.entries(byKind).map(([kind, consumer]) => ({
            remoteId: +remoteId,
            kind,
            consumer
          }))
      ),
      routerRtpCapabilities: routerRtpCapabilities.current,
      deviceRtpCapabilities: deviceRtpCapabilities.current
    }),
    [
      producerTransport,
      consumerTransport,
      consumers,
      localAudioProducer,
      localVideoProducer,
      localScreenShareProducer,
      localScreenShareAudioProducer
    ]
  );

  useEffect(
    () => registerVoiceDebugSource(getVoiceDebugSource),
    [getVoiceDebugSource]
  );

  useEffect(() => {
    const previousVoiceChannelId = previousVoiceChannelIdRef.current;

    previousVoiceChannelIdRef.current = currentVoiceChannelId;

    if (
      previousVoiceChannelId !== undefined &&
      currentVoiceChannelId === undefined
    ) {
      voiceLogger.info('session: left voice channel, releasing resources', {
        channelId: previousVoiceChannelId
      });
      cleanup();
    }
  }, [currentVoiceChannelId, cleanup]);

  useEffect(() => {
    return () => {
      voiceLogger.info('session: provider unmounting');
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const contextValue = useMemo<TVoiceProvider>(
    () => ({
      loading,
      connectionStatus: shownConnectionStatus,
      audioVideoRefsMap: audioVideoRefsMap.current,
      isScreenShareSupported,
      getOrCreateRefs,
      getConsumerCodec,
      getStreamQuality,
      getStreamQualityLayers,
      setStreamQuality,
      isSimulcastConsumer,
      isStreamPaused,
      isStreamUnplayable,
      leagueFollowActive,
      sourceLoss,
      actOnSourceLoss,
      disableLeagueFollow,
      setStreamPaused,
      setStreamVisible,
      join,

      toggleMic,
      toggleSound,
      toggleWebcam,
      toggleScreenShare,
      switchScreenShare,
      ownVoiceState,

      localAudioStream,
      localVideoStream,
      localScreenShareStream: nativePreviewStream ?? localScreenShareStream,
      localScreenShareAudioStream,

      remoteUserStreams,
      externalStreams
    }),
    [
      loading,
      shownConnectionStatus,
      isScreenShareSupported,
      getOrCreateRefs,
      getConsumerCodec,
      getStreamQuality,
      getStreamQualityLayers,
      setStreamQuality,
      isSimulcastConsumer,
      isStreamPaused,
      isStreamUnplayable,
      leagueFollowActive,
      sourceLoss,
      actOnSourceLoss,
      disableLeagueFollow,
      setStreamPaused,
      setStreamVisible,
      join,

      toggleMic,
      toggleSound,
      toggleWebcam,
      toggleScreenShare,
      switchScreenShare,
      ownVoiceState,

      localAudioStream,
      localVideoStream,
      localScreenShareStream,
      nativePreviewStream,
      localScreenShareAudioStream,
      remoteUserStreams,
      externalStreams
    ]
  );

  const statsContextValue = useMemo(
    () => ({ stats: transportStats, subscribe: subscribeToStats }),
    [transportStats, subscribeToStats]
  );

  return (
    <VoiceProviderContext.Provider value={contextValue}>
      <VoiceStatsContext.Provider value={statsContextValue}>
        <div className="relative">
          <DetachedStreams />
          <VoicePopout />
          <FloatingPinnedCard
            remoteUserStreams={remoteUserStreams}
            externalStreams={externalStreams}
            localScreenShareStream={localScreenShareStream}
            localVideoStream={localVideoStream}
          />
          <VoiceMinigamesProvider
            connected={connectionStatus === ConnectionStatus.CONNECTED}
          >
            {children}
          </VoiceMinigamesProvider>
        </div>
      </VoiceStatsContext.Provider>
    </VoiceProviderContext.Provider>
  );
});

export { VoiceProvider, VoiceProviderContext };
