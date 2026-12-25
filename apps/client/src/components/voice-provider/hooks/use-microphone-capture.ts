import { updateOwnVoiceState } from '@/features/server/voice/actions';
import { ownVoiceStateSelector } from '@/features/server/voice/selectors';
import { store } from '@/features/store';
import {
  clampMicrophoneDecibels,
  MICROPHONE_GATE_CLOSE_HOLD_MS,
  MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
} from '@/helpers/audio-gate';
import { getMicrophoneCaptureConstraints } from '@/helpers/audio-worklet/microphone-context';
import { voiceMicDspStatus } from '@/helpers/audio-worklet/microphone-dsp-status';
import {
  createNsChain,
  type TNsChain
} from '@/helpers/audio-worklet/ns-worklet';
import { voiceLogger } from '@/helpers/browser-logger';
import { releaseCaptureResources } from '@/helpers/media-capture-resources';
import { getTRPCClient } from '@/lib/trpc';
import type { TDeviceSettings } from '@/types';
import { StreamKind, type TVoiceUserState } from '@sharkord/shared';
import type { AppData, Producer, Transport } from 'mediasoup-client/types';
import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from 'react';
import { setRtpPriority } from '../rtp-priority';

type TUseMicrophoneCaptureParams = {
  devices: TDeviceSettings;
  pushToTalk: boolean;
  ownVoiceState: Pick<
    TVoiceUserState,
    'micMuted' | 'soundMuted' | 'serverMuted'
  >;
  producerTransport: RefObject<Transport<AppData> | undefined>;
  localAudioProducer: RefObject<Producer<AppData> | undefined>;
  setLocalAudioStream: Dispatch<SetStateAction<MediaStream | undefined>>;
};

const useMicrophoneCapture = ({
  devices,
  pushToTalk,
  ownVoiceState,
  producerTransport,
  localAudioProducer,
  setLocalAudioStream
}: TUseMicrophoneCaptureParams) => {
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
  const pushToTalkRef = useRef(pushToTalk);
  const heldRef = useRef(false);

  const syncTransmitMicrophoneTrackState = useCallback(() => {
    const track = transmitMicrophoneTrackRef.current;

    if (!track) return;

    const voice = ownVoiceStateSelector(store.getState());
    const shouldEnable =
      !voice.micMuted &&
      !voice.soundMuted &&
      !voice.serverMuted &&
      (!pushToTalkRef.current || heldRef.current);

    if (track.enabled !== shouldEnable) {
      track.enabled = shouldEnable;
    }
  }, []);

  const cleanupMicProcessingResources = useCallback(() => {
    voiceLogger.info('mic: releasing capture resources');
    micCaptureGenerationRef.current++;
    const chain = micDspChainRef.current;
    const resources = {
      streams: [rawMicrophoneStreamRef.current],
      tracks: [transmitMicrophoneTrackRef.current, chain?.outputTrack],
      contexts: chain?.contexts ?? []
    };

    // Retire the owner before releasing resources; late completions only
    // release their own local objects.
    micDspChainRef.current = null;
    rawMicrophoneStreamRef.current = null;
    transmitMicrophoneTrackRef.current = null;
    voiceMicDspStatus.reset();
    releaseCaptureResources(resources);
  }, []);

  useEffect(() => {
    if (pushToTalkRef.current !== pushToTalk) heldRef.current = false;
    pushToTalkRef.current = pushToTalk;
    syncTransmitMicrophoneTrackState();
  }, [
    ownVoiceState.micMuted,
    ownVoiceState.soundMuted,
    ownVoiceState.serverMuted,
    pushToTalk,
    syncTransmitMicrophoneTrackState
  ]);

  const setPushToTalkHeld = useCallback(
    (held: boolean) => {
      heldRef.current = held;
      syncTransmitMicrophoneTrackState();
    },
    [syncTransmitMicrophoneTrackState]
  );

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
    micDspChainRef.current?.updateGate({
      enabled: next.gateEnabled,
      thresholdDb: clampMicrophoneDecibels(next.gateThresholdDb),
      holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
    });
  }, [
    devices.noiseSuppression,
    devices.autoGainControl,
    devices.echoCancellation,
    devices.noiseGateEnabled,
    devices.noiseGateThresholdDb,
    pushToTalk
  ]);

  const startMicStream = useCallback(async () => {
    const transport = producerTransport.current;
    if (!transport || transport.closed) return false;
    if (
      localAudioProducer.current &&
      !localAudioProducer.current.closed &&
      transmitMicrophoneTrackRef.current?.readyState === 'live'
    )
      return true;
    cleanupMicProcessingResources();
    const generation = micCaptureGenerationRef.current;
    const isStale = () =>
      micCaptureGenerationRef.current !== generation ||
      producerTransport.current !== transport ||
      transport.closed;
    try {
      voiceLogger.info('mic: starting');

      const micStreamConstraints: MediaStreamConstraints = {
        audio: getMicrophoneCaptureConstraints({
          microphoneId: devices.microphoneId,
          autoGainControl: devices.autoGainControl,
          echoCancellation: devices.echoCancellation,
          noiseSuppression: devices.noiseSuppression,
          stereoInput: devices.stereoInput
        }),
        video: false
      };

      voiceLogger.info('mic: requesting stream', {
        constraints: micStreamConstraints
      });

      const rawStream =
        await navigator.mediaDevices.getUserMedia(micStreamConstraints);
      if (isStale()) {
        releaseCaptureResources({ streams: [rawStream] });
        return false;
      }

      voiceLogger.info('mic: stream obtained', {
        trackId: rawStream.getAudioTracks()[0]?.id,
        label: rawStream.getAudioTracks()[0]?.label
      });

      rawMicrophoneStreamRef.current = rawStream;

      const rawAudioTrack = rawStream.getAudioTracks()[0];

      if (rawAudioTrack) {
        const initialDsp = liveDspSettingsRef.current;
        const chain = await createNsChain(
          initialDsp.mode,
          rawStream,
          'voice',
          initialDsp,
          {
            enabled: initialDsp.gateEnabled,
            thresholdDb: clampMicrophoneDecibels(initialDsp.gateThresholdDb),
            holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
          },
          devices.stereoInput
        );
        if (isStale() || rawMicrophoneStreamRef.current !== rawStream) {
          releaseCaptureResources({
            streams: [rawStream],
            tracks: [chain.outputTrack],
            contexts: chain.contexts
          });
          if (micCaptureGenerationRef.current === generation)
            cleanupMicProcessingResources();
          return false;
        }
        micDspChainRef.current = chain;
        const latestDsp = liveDspSettingsRef.current;
        if (
          latestDsp.mode !== initialDsp.mode ||
          latestDsp.autoGainControl !== initialDsp.autoGainControl ||
          latestDsp.echoCancellation !== initialDsp.echoCancellation
        ) {
          void chain.updateSettings(latestDsp.mode, latestDsp);
        }
        chain.updateGate({
          enabled: latestDsp.gateEnabled,
          thresholdDb: clampMicrophoneDecibels(latestDsp.gateThresholdDb),
          holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
        });
        const transmitTrack = chain.outputTrack;
        const transmitStream = new MediaStream([transmitTrack]);
        transmitMicrophoneTrackRef.current = transmitTrack;
        syncTransmitMicrophoneTrackState();

        voiceLogger.info('mic: audio track obtained', {
          trackId: rawAudioTrack.id,
          readyState: rawAudioTrack.readyState,
          settings: rawAudioTrack.getSettings()
        });

        if (isStale()) {
          if (micCaptureGenerationRef.current === generation)
            cleanupMicProcessingResources();
          return false;
        }
        const audioProducer = await transport.produce({
          track: transmitTrack,
          codecOptions: {
            opusStereo: devices.stereoInput,
            opusFec: true,
            opusDtx: true,
            opusMaxPlaybackRate: 48000,
            opusMaxAverageBitrate: devices.microphoneBitrate * 1000
          },
          appData: { kind: StreamKind.AUDIO }
        });
        if (isStale()) {
          audioProducer.close();
          if (micCaptureGenerationRef.current === generation)
            cleanupMicProcessingResources();
          return false;
        }
        localAudioProducer.current = audioProducer;
        setRtpPriority(audioProducer.rtpSender, 'high').catch(() => undefined);
        setLocalAudioStream(transmitStream);

        voiceLogger.info('mic: producer created', {
          producerId: localAudioProducer.current.id
        });

        audioProducer.observer.on('close', async () => {
          if (
            producerTransport.current !== transport ||
            localAudioProducer.current !== audioProducer
          )
            return;
          voiceLogger.info('mic: producer closed');

          const trpc = getTRPCClient();

          try {
            await trpc.voice.closeProducer.mutate({
              kind: StreamKind.AUDIO,
              producerId: audioProducer.id
            });
          } catch (error) {
            voiceLogger.error(
              'mic: closing producer on the server failed',
              error
            );
          }
        });

        const lost = () => {
          if (
            micCaptureGenerationRef.current !== generation ||
            localAudioProducer.current !== audioProducer
          )
            return;
          voiceLogger.warn('mic: track ended, cleaning up');
          audioProducer.close();
          localAudioProducer.current = undefined;
          cleanupMicProcessingResources();
          setLocalAudioStream(undefined);
          updateOwnVoiceState({ micMuted: true });
          void getTRPCClient()
            .voice.updateState.mutate({ micMuted: true })
            .catch(() => undefined);
        };
        rawAudioTrack.onended = lost;
        // The connection was lost, not the microphone. Keep the user's mute
        // choice: voice reconciliation starts the capture on the new transport.
        audioProducer.on('transportclose', () => {
          if (
            micCaptureGenerationRef.current !== generation ||
            localAudioProducer.current !== audioProducer
          )
            return;
          voiceLogger.warn('mic: transport closed, waiting for a new one');
          localAudioProducer.current = undefined;
          cleanupMicProcessingResources();
          setLocalAudioStream(undefined);
        });
        return true;
      } else {
        throw new Error('Failed to obtain audio track from microphone');
      }
    } catch (error) {
      if (micCaptureGenerationRef.current !== generation) return false;
      cleanupMicProcessingResources();
      setLocalAudioStream(undefined);
      voiceLogger.error('mic: start failed', error);
      return false;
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
    devices.noiseSuppression,
    devices.stereoInput,
    devices.microphoneBitrate
  ]);

  return { startMicStream, cleanupMicProcessingResources, setPushToTalkHeld };
};

export { useMicrophoneCapture };
