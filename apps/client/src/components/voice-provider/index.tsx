import { usePushToTalkActive } from '@/features/app/hooks';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { SoundType } from '@/features/server/types';
import { updateOwnVoiceState } from '@/features/server/voice/actions';
import { useOwnVoiceState } from '@/features/server/voice/hooks';
import { store } from '@/features/store';
import {
  clampMicrophoneDecibels,
  MICROPHONE_GATE_CLOSE_HOLD_MS,
  MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
} from '@/helpers/audio-gate';
import {
  createMicrophoneAudioContext,
  MICROPHONE_SAMPLE_RATE
} from '@/helpers/audio-worklet/microphone-context';
import { voiceMicDspStatus } from '@/helpers/audio-worklet/microphone-dsp-status';
import {
  createNoiseGateWorkletNode,
  getNoiseGateWorkletAvailabilitySnapshot,
  markNoiseGateWorkletUnavailable,
  postNoiseGateWorkletConfig
} from '@/helpers/audio-worklet/noise-gate-worklet';
import {
  createNsChain,
  type TNsChain
} from '@/helpers/audio-worklet/ns-worklet';
import { playSound } from '@/helpers/sounds';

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
import { getResWidthHeight } from '@/helpers/get-res-with-height';
import { releaseStalePictureInPicture } from '@/helpers/picture-in-picture';
import { registerVoiceDebugSource } from '@/helpers/voice-debug';
import { useScreenShareSupport } from '@/hooks/use-screen-share-support';
import { getTRPCClient } from '@/lib/trpc';
import { NoiseSuppression, VideoCodec, type TStreamQuality } from '@/types';
import {
  clampStreamBitrate,
  DEFAULT_BITRATE,
  StreamKind,
  type ConsumerType,
  type TPausableStreamKind,
  type TStreamQualityLayer,
  type TVoiceUserState
} from '@sharkord/shared';
import { t } from 'i18next';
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
  useMemo,
  useRef,
  useState
} from 'react';
import { toast } from 'sonner';
import { useDevices } from '../devices-provider/hooks/use-devices';
import { startAdaptiveScreenShare } from './adaptive-screen-share';
import { captureLeagueWindow } from './capture-league-window';
import {
  clearVoiceControlsBridge,
  setVoiceControlsBridge
} from './controls-bridge';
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
import { useLocalStreams } from './hooks/use-local-streams';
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
import { limitScreenCapture } from './screen-capture-limits';
import { preferScreenShareFrameRate } from './screen-share-degradation';
import { maintainScreenShare } from './screen-share-recovery';
import { VoiceStatsContext } from './stats-context';
import { VolumeControlProvider } from './volume-control-context';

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
  ) => Promise<void>;
  init: (
    routerRtpCapabilities: RtpCapabilities,
    channelId: number
  ) => Promise<void>;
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
  disableLeagueFollow: () => {},
  setStreamPaused: () => Promise.resolve(),
  setStreamVisible: () => Promise.resolve(),
  init: () => Promise.resolve(),
  toggleMic: () => Promise.resolve(),
  toggleSound: () => Promise.resolve(),
  toggleWebcam: () => Promise.resolve(),
  toggleScreenShare: () => Promise.resolve(),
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

  const setRemoteStreamPaused = useCallback(
    (remoteId: number, kind: StreamKind, paused: boolean) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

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

  const remotePausedStreamsRef = useRef(remotePausedStreams);

  useEffect(() => {
    remotePausedStreamsRef.current = remotePausedStreams;
  }, [remotePausedStreams]);

  const streamViewerCounts = useRef(new Map<string, number>());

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
    cleanupTransports,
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
    isStreamHidden
  });

  const setStreamPaused = useCallback(
    async (remoteId: number, kind: TPausableStreamKind, paused: boolean) => {
      savePausedStreamToStorage(remoteId, kind, paused);

      const kinds: TPausableStreamKind[] = [kind];

      // screen audio shares the stored choice, but its consumer has to be paused separately
      if (
        kind === StreamKind.SCREEN &&
        consumers.current[remoteId]?.[StreamKind.SCREEN_AUDIO]
      ) {
        kinds.push(StreamKind.SCREEN_AUDIO);
      }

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
    [consumers, setRemoteStreamPaused, isStreamHidden]
  );

  const setStreamVisible = useCallback(
    async (remoteId: number, kind: TPausableStreamKind, visible: boolean) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);
      const count = streamViewerCounts.current.get(key) ?? 0;
      const nextCount = Math.max(0, count + (visible ? 1 : -1));

      if (nextCount === 0) {
        streamViewerCounts.current.delete(key);
      } else {
        streamViewerCounts.current.set(key, nextCount);
      }

      if (count > 0 === nextCount > 0) return;

      if (remotePausedStreamsRef.current[key]) return;
      if (!consumers.current[remoteId]?.[kind]) return;

      try {
        const trpc = getTRPCClient();

        await trpc.voice.setConsumerPaused.mutate({
          remoteId,
          kind,
          paused: !visible
        });
      } catch (error) {
        voiceLogger.error('consumer: visibility change failed', error, {
          remoteId,
          kind,
          visible
        });
      }
    },
    [consumers]
  );

  const {
    stats: transportStats,
    subscribe: subscribeToStats,
    startMonitoring,
    stopMonitoring,
    resetStats,
    setScreenShareProducer
  } = useTransportStats();
  const micCaptureGenerationRef = useRef(0);
  const micDspChainRef = useRef<TNsChain | null>(null);
  const liveDspSettingsRef = useRef({
    mode: devices.noiseSuppression,
    autoGainControl: devices.autoGainControl,
    echoCancellation: devices.echoCancellation,
    gateEnabled: !!devices.noiseGateEnabled && !pushToTalk,
    gateThresholdDb:
      devices.noiseGateThresholdDb ?? MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
  });
  const rawMicrophoneStreamRef = useRef<MediaStream | null>(null);
  const transmitMicrophoneTrackRef = useRef<MediaStreamTrack | null>(null);
  const microphoneNoiseGateAudioContextRef = useRef<AudioContext | null>(null);
  const microphoneNoiseGateWorkletNodeRef = useRef<AudioWorkletNode | null>(
    null
  );
  const nsAudioContextsRef = useRef<AudioContext[]>([]);
  const micMutedRef = useRef(ownVoiceState.micMuted);

  const syncTransmitMicrophoneTrackState = useCallback(() => {
    const track = transmitMicrophoneTrackRef.current;

    if (!track) return;

    const shouldEnable = !micMutedRef.current;

    if (track.enabled !== shouldEnable) {
      track.enabled = shouldEnable;
    }
  }, []);

  const cleanupMicProcessingResources = useCallback(() => {
    voiceLogger.info('mic: releasing capture resources');
    micCaptureGenerationRef.current++;
    micDspChainRef.current = null;
    voiceMicDspStatus.reset();

    if (microphoneNoiseGateWorkletNodeRef.current) {
      microphoneNoiseGateWorkletNodeRef.current.disconnect();
      microphoneNoiseGateWorkletNodeRef.current = null;
    }

    if (microphoneNoiseGateAudioContextRef.current) {
      microphoneNoiseGateAudioContextRef.current.close();
      microphoneNoiseGateAudioContextRef.current = null;
    }

    nsAudioContextsRef.current.forEach((ctx) => ctx.close());
    nsAudioContextsRef.current = [];

    rawMicrophoneStreamRef.current
      ?.getTracks()
      .forEach((track) => track.stop());
    rawMicrophoneStreamRef.current = null;

    transmitMicrophoneTrackRef.current?.stop();
    transmitMicrophoneTrackRef.current = null;
  }, []);

  useEffect(() => {
    micMutedRef.current = ownVoiceState.micMuted;
    syncTransmitMicrophoneTrackState();
  }, [ownVoiceState.micMuted, syncTransmitMicrophoneTrackState]);

  useEffect(() => {
    const next = {
      mode: devices.noiseSuppression,
      autoGainControl: devices.autoGainControl,
      echoCancellation: devices.echoCancellation,
      gateEnabled: !!devices.noiseGateEnabled && !pushToTalk,
      gateThresholdDb:
        devices.noiseGateThresholdDb ?? MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
    };
    const previous = liveDspSettingsRef.current;
    liveDspSettingsRef.current = next;
    if (
      previous.mode !== next.mode ||
      previous.autoGainControl !== next.autoGainControl ||
      previous.echoCancellation !== next.echoCancellation
    ) {
      void micDspChainRef.current?.updateSettings(next.mode, next);
    }
    if (microphoneNoiseGateWorkletNodeRef.current) {
      postNoiseGateWorkletConfig(microphoneNoiseGateWorkletNodeRef.current, {
        enabled: next.gateEnabled,
        thresholdDb: clampMicrophoneDecibels(next.gateThresholdDb),
        holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
      });
    }
  }, [
    devices.noiseSuppression,
    devices.autoGainControl,
    devices.echoCancellation,
    devices.noiseGateEnabled,
    devices.noiseGateThresholdDb,
    pushToTalk
  ]);

  const startMicStream = useCallback(async () => {
    cleanupMicProcessingResources();
    const generation = micCaptureGenerationRef.current;
    const isStale = () => micCaptureGenerationRef.current !== generation;
    try {
      voiceLogger.info('mic: starting');

      const useStandardNs =
        devices.noiseSuppression === NoiseSuppression.STANDARD;

      const hasSpecificMic =
        !!devices.microphoneId && devices.microphoneId !== 'default';

      const micStreamConstraints: MediaStreamConstraints = {
        audio: {
          deviceId: hasSpecificMic
            ? { exact: devices.microphoneId }
            : undefined,
          autoGainControl: devices.autoGainControl,
          echoCancellation: devices.echoCancellation,
          noiseSuppression: useStandardNs,
          sampleRate: { ideal: MICROPHONE_SAMPLE_RATE },
          channelCount: 1
        },
        video: false
      };

      voiceLogger.info('mic: requesting stream', {
        constraints: micStreamConstraints
      });

      const rawStream =
        await navigator.mediaDevices.getUserMedia(micStreamConstraints);
      if (isStale()) {
        rawStream.getTracks().forEach((track) => track.stop());
        return;
      }

      voiceLogger.info('mic: stream obtained', {
        trackId: rawStream.getAudioTracks()[0]?.id,
        label: rawStream.getAudioTracks()[0]?.label
      });

      rawMicrophoneStreamRef.current = rawStream;

      const rawAudioTrack = rawStream.getAudioTracks()[0];

      if (rawAudioTrack) {
        const noiseGateAvailability = getNoiseGateWorkletAvailabilitySnapshot();
        const initialDsp = liveDspSettingsRef.current;
        const shouldUseNoiseGate = initialDsp.gateEnabled;
        const chain = await createNsChain(
          initialDsp.mode,
          rawStream,
          'voice',
          initialDsp
        );
        if (isStale() || rawMicrophoneStreamRef.current !== rawStream) {
          chain.outputTrack.stop();
          chain.contexts.forEach(
            (ctx) => void ctx.close().catch(() => undefined)
          );
          return;
        }
        nsAudioContextsRef.current = chain.contexts;
        micDspChainRef.current = chain;
        const latestDsp = liveDspSettingsRef.current;
        if (
          latestDsp.mode !== initialDsp.mode ||
          latestDsp.autoGainControl !== initialDsp.autoGainControl ||
          latestDsp.echoCancellation !== initialDsp.echoCancellation
        ) {
          void chain.updateSettings(latestDsp.mode, latestDsp);
        }
        let transmitTrack = chain.outputTrack;
        let transmitStream = new MediaStream([transmitTrack]);
        voiceLogger.info('mic: 48 kHz noise suppression pipeline created');

        if (noiseGateAvailability.available) {
          let audioContext: AudioContext | null = null;

          try {
            audioContext = createMicrophoneAudioContext();
            const source = audioContext.createMediaStreamSource(transmitStream);
            const noiseGateNode = await createNoiseGateWorkletNode(
              audioContext,
              {
                enabled: liveDspSettingsRef.current.gateEnabled,
                thresholdDb: clampMicrophoneDecibels(
                  liveDspSettingsRef.current.gateThresholdDb
                ),
                holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
              }
            );
            const destination = audioContext.createMediaStreamDestination();
            destination.channelCount = 1;

            source.connect(noiseGateNode);
            noiseGateNode.connect(destination);
            await audioContext.resume();
            if (isStale()) {
              destination.stream.getTracks().forEach((track) => track.stop());
              await audioContext.close().catch(() => undefined);
              return;
            }

            const processedTrack = destination.stream.getAudioTracks()[0];

            if (processedTrack) {
              microphoneNoiseGateAudioContextRef.current = audioContext;
              microphoneNoiseGateWorkletNodeRef.current = noiseGateNode;
              postNoiseGateWorkletConfig(noiseGateNode, {
                enabled: liveDspSettingsRef.current.gateEnabled,
                thresholdDb: clampMicrophoneDecibels(
                  liveDspSettingsRef.current.gateThresholdDb
                ),
                holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
              });
              transmitTrack = processedTrack;
              transmitStream = destination.stream;
            } else {
              noiseGateNode.disconnect();
              audioContext.close();
              audioContext = null;
              voiceLogger.warn(
                'mic: noise gate produced no track, using ungated stream'
              );
            }
          } catch (error) {
            if (audioContext) {
              audioContext.close();
            }

            voiceLogger.error(
              'mic: noise gate worklet failed, using ungated stream',
              error
            );
            markNoiseGateWorkletUnavailable(
              'Failed to initialize the noise gate audio processor.'
            );
          }
        } else if (shouldUseNoiseGate && !noiseGateAvailability.available) {
          voiceLogger.warn(
            'mic: noise gate unavailable, using ungated stream',
            {
              reason: noiseGateAvailability.reason
            }
          );
        }

        if (isStale()) {
          transmitTrack.stop();
          return;
        }
        transmitMicrophoneTrackRef.current = transmitTrack;
        setLocalAudioStream(transmitStream);
        syncTransmitMicrophoneTrackState();

        voiceLogger.info('mic: audio track obtained', {
          trackId: rawAudioTrack.id,
          readyState: rawAudioTrack.readyState,
          settings: rawAudioTrack.getSettings()
        });

        if (!producerTransport.current) {
          throw new Error('Producer transport is not available');
        }

        const audioProducer = await producerTransport.current.produce({
          track: transmitTrack,
          codecOptions: {
            opusStereo: false,
            opusFec: true,
            opusDtx: false,
            opusMaxPlaybackRate: 48000,
            opusMaxAverageBitrate: 128000
          },
          appData: { kind: StreamKind.AUDIO }
        });
        if (isStale()) {
          audioProducer.close();
          return;
        }
        localAudioProducer.current = audioProducer;

        voiceLogger.info('mic: producer created', {
          producerId: localAudioProducer.current.id
        });

        localAudioProducer.current?.observer.on('close', async () => {
          voiceLogger.info('mic: producer closed');

          const trpc = getTRPCClient();

          try {
            await trpc.voice.closeProducer.mutate({
              kind: StreamKind.AUDIO
            });
          } catch (error) {
            voiceLogger.error(
              'mic: closing producer on the server failed',
              error
            );
          }
        });

        rawAudioTrack.onended = () => {
          if (isStale()) return;
          voiceLogger.warn('mic: track ended, cleaning up');

          transmitStream.getAudioTracks().forEach((track) => {
            track.stop();
          });
          cleanupMicProcessingResources();
          localAudioProducer.current?.close();

          setLocalAudioStream(undefined);
        };
      } else {
        rawStream.getTracks().forEach((track) => track.stop());
        throw new Error('Failed to obtain audio track from microphone');
      }
    } catch (error) {
      if (isStale()) return;
      cleanupMicProcessingResources();
      setLocalAudioStream(undefined);
      voiceLogger.error('mic: start failed', error);
    }
  }, [
    cleanupMicProcessingResources,
    producerTransport,
    setLocalAudioStream,
    localAudioProducer,
    syncTransmitMicrophoneTrackState,
    devices.microphoneId,
    devices.autoGainControl,
    devices.echoCancellation,
    devices.noiseSuppression
  ]);

  const startWebcamStream = useCallback(async () => {
    try {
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

      voiceLogger.info('webcam: stream obtained', {
        trackId: stream.getVideoTracks()[0]?.id,
        label: stream.getVideoTracks()[0]?.label
      });

      setLocalVideoStream(stream);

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
        localVideoProducer.current = await producerTransport.current?.produce(
          webcamProducerOptions
        );

        voiceLogger.info('webcam: producer created', {
          producerId: localVideoProducer.current?.id
        });

        localVideoProducer.current?.observer.on('close', async () => {
          voiceLogger.info('webcam: producer closed');

          const trpc = getTRPCClient();

          try {
            await trpc.voice.closeProducer.mutate({
              kind: StreamKind.VIDEO
            });
          } catch (error) {
            voiceLogger.error(
              'webcam: closing producer on the server failed',
              error
            );
          }
        });

        videoTrack.onended = () => {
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
  const screenShareRecoveryRef = useRef<
    ReturnType<typeof maintainScreenShare> | undefined
  >(undefined);
  const [leagueFollowActive, setLeagueFollowActive] = useState(false);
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
    screenShareRecoveryRef.current?.();
    screenShareRecoveryRef.current = undefined;
    screenShareCaptureRef.current?.getTracks().forEach((track) => track.stop());
    screenShareCaptureRef.current = undefined;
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
        const sessionValid = () => options?.quickSessionValid?.() ?? true;
        if (!sessionValid())
          throw new Error('Quick Stream voice session changed');
        // Never log a local capture ticket or window identity.
        voiceLogger.info('screen: starting', { quick: !!quickTarget });
        const screenSettings = options?.settings ?? devices;
        const wantsSystemAudio = !quickTarget && (options?.systemAudio ?? true);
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
          throw new Error('Quick Stream voice session changed');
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
          stream.getTracks().forEach((track) => track.stop());
          throw new Error('Voice session changed while selecting capture');
        }
        screenShareCaptureRef.current = stream;

        if (wantsSystemAudio && stream.getAudioTracks().length === 0) {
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

        if (videoTrack) {
          const capture = await limitScreenCapture(videoTrack, captureLimits);
          if (
            screenShareCaptureRef.current !== stream ||
            producerTransport.current !== transport ||
            transport.closed ||
            videoTrack.readyState !== 'live'
          ) {
            stream.getTracks().forEach((track) => track.stop());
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

          voiceLogger.info('screen: producer created', {
            producerId: localScreenShareProducer.current?.id
          });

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
                onError: (error) => {
                  voiceLogger.warn('screen: adaptive quality unavailable', {
                    error: String(error)
                  });
                }
              });
              adaptiveProducer.observer.on('close', stopAdaptive);
            };
            if (screenSettings.screenContentHint === 'motion') {
              // Serialize the initial setParameters with the adaptive writer.
              void preferScreenShareFrameRate(
                adaptiveProducer.rtpSender,
                screenSettings.screenContentHint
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
              startAdaptive();
            }
          }

          localScreenShareProducer.current?.observer.on('close', async () => {
            if (
              producerTransport.current !== transport ||
              localScreenShareProducer.current !== createdVideoProducer
            )
              return;
            voiceLogger.info('screen: producer closed');

            const trpc = getTRPCClient();

            try {
              await trpc.voice.closeProducer.mutate({
                kind: StreamKind.SCREEN
              });
            } catch (error) {
              voiceLogger.error(
                'screen: closing producer on the server failed',
                error
              );
            }
          });

          if (audioTrack) {
            voiceLogger.info('screen audio: audio track obtained', {
              trackId: audioTrack.id,
              settings: audioTrack.getSettings()
            });

            const createdAudioProducer = await transport.produce({
              track: audioTrack,
              codecOptions: {
                opusStereo: true,
                opusFec: true,
                opusDtx: false,
                opusMaxPlaybackRate: 48000,
                opusMaxAverageBitrate: 128000
              },
              appData: { kind: StreamKind.SCREEN_AUDIO }
            });
            if (
              transport.closed ||
              producerTransport.current !== transport ||
              screenShareCaptureRef.current !== stream ||
              !sessionValid()
            ) {
              createdAudioProducer.close();
              throw new Error('Screen share cancelled');
            }
            localScreenShareAudioProducer.current = createdAudioProducer;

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

                const trpc = getTRPCClient();

                try {
                  await trpc.voice.closeProducer.mutate({
                    kind: StreamKind.SCREEN_AUDIO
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
                localScreenShareAudioProducer.current !== createdAudioProducer
              )
                return;
              localScreenShareAudioProducer.current?.close();
              localScreenShareAudioProducer.current = undefined;
              setLocalScreenShareAudio(undefined);
            };
          }

          const producer = localScreenShareProducer.current;
          if (
            !producer ||
            producer.closed ||
            screenShareCaptureRef.current !== stream
          ) {
            throw new Error('Screen share cancelled');
          }
          screenShareRecoveryRef.current = maintainScreenShare({
            track: videoTrack,
            audioTracks: stream.getAudioTracks(),
            getTarget: canFollowLeague
              ? desktopApi?.getLeagueCaptureTarget
              : undefined,
            onFollowChanged: (active) => {
              if (screenShareCaptureRef.current === stream) {
                setLeagueFollowActive(active);
              }
            },
            capture: (id) => captureLeagueWindow(id, screenSettings),
            replace: async (track) => {
              if (screenShareCaptureRef.current !== stream || producer.closed) {
                throw new Error('Screen share cancelled');
              }
              await producer.replaceTrack({ track });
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
            onExpired: () => {
              if (
                screenShareCaptureRef.current !== stream ||
                localScreenShareProducer.current !== producer
              )
                return;
              voiceLogger.info('screen: source recovery expired');
              stopScreenShareStream();
              updateOwnVoiceState({ sharingScreen: false });
              playSound(SoundType.OWN_USER_STOPPED_SCREENSHARE);
              void getTRPCClient()
                .voice.updateState.mutate({ sharingScreen: false })
                .catch((error) => {
                  voiceLogger.error(
                    'screen: updating state after source loss failed',
                    error
                  );
                });
            },
            onError: (error) =>
              voiceLogger.warn('screen: League source recovery failed', {
                error: String(error)
              })
          });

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
          pendingCapture?.getTracks().forEach((track) => track.stop());
          throw error;
        }
        cancelScreenShareRecovery();
        stopDesktopSystemAudio();

        localScreenShareAudioProducer.current?.close();
        localScreenShareAudioProducer.current = undefined;
        localScreenShareProducer.current?.close();
        localScreenShareProducer.current = undefined;

        setLocalScreenShare(undefined);
        setLocalScreenShareAudio(undefined);
        voiceLogger.error('screen: start failed', error);
        throw error;
      }
    },
    [
      cancelScreenShareRecovery,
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
        await createConsumerTransport(device);

        // start the microphone before consuming so firefox has an active
        // getUserMedia capture when the recv transport gathers candidates
        await startMicStream();

        deviceRtpCapabilities.current = recvRtpCapabilities;

        await consumeExistingProducers(recvRtpCapabilities);

        startMonitoring(producerTransport.current, consumerTransport.current);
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
    toggleQuickStream
  } = useVoiceControls({
    startMicStream,
    localAudioStream,
    startWebcamStream,
    stopWebcamStream,
    startScreenShareStream,
    stopScreenShareStream,
    getScreenShareIdentity,
    getVoiceSessionIdentity
  });

  useVoiceHotkeys({ toggleMic, toggleSound, toggleQuickStream });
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
      setMicMuted: setMicMutedForBridge,
      setSoundMuted: setSoundMutedForBridge
    });

    return () => {
      clearVoiceControlsBridge();
    };
  }, [setMicMutedForBridge, setSoundMutedForBridge]);

  useVoiceEvents({
    consume,
    removeRemoteUserStream,
    removeExternalStreamTrack,
    removeExternalStream,
    setRemoteStreamUnplayable,
    clearRemoteUserStreamsForUser,
    stopClosedOwnStreamRef,
    rtpCapabilitiesRef: deviceRtpCapabilities,
    isVoiceSessionActive:
      connectionStatus === ConnectionStatus.CONNECTING ||
      connectionStatus === ConnectionStatus.CONNECTED
  });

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
      connectionStatus,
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
      disableLeagueFollow,
      setStreamPaused,
      setStreamVisible,
      init,

      toggleMic,
      toggleSound,
      toggleWebcam,
      toggleScreenShare,
      ownVoiceState,

      localAudioStream,
      localVideoStream,
      localScreenShareStream,
      localScreenShareAudioStream,

      remoteUserStreams,
      externalStreams
    }),
    [
      loading,
      connectionStatus,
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
      disableLeagueFollow,
      setStreamPaused,
      setStreamVisible,
      init,

      toggleMic,
      toggleSound,
      toggleWebcam,
      toggleScreenShare,
      ownVoiceState,

      localAudioStream,
      localVideoStream,
      localScreenShareStream,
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
        <VolumeControlProvider>
          <div className="relative">
            <FloatingPinnedCard
              remoteUserStreams={remoteUserStreams}
              externalStreams={externalStreams}
              localScreenShareStream={localScreenShareStream}
              localVideoStream={localVideoStream}
            />
            {children}
          </div>
        </VolumeControlProvider>
      </VoiceStatsContext.Provider>
    </VoiceProviderContext.Provider>
  );
});

export { VoiceProvider, VoiceProviderContext };
