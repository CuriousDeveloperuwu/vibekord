import {
  clampMicrophoneDecibels,
  MICROPHONE_GATE_CLOSE_HOLD_MS,
  MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
} from '@/helpers/audio-gate';
import {
  createMicrophoneAudioContext,
  getMicrophoneCaptureConstraints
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

type TUseMicrophoneCaptureParams = {
  devices: TDeviceSettings;
  pushToTalk: boolean;
  ownVoiceState: Pick<TVoiceUserState, 'micMuted'>;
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
  const microphoneNoiseGateAudioContextRef = useRef<AudioContext | null>(null);
  const microphoneNoiseGateWorkletNodeRef = useRef<AudioWorkletNode | null>(
    null
  );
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
    const chain = micDspChainRef.current;
    const resources = {
      streams: [rawMicrophoneStreamRef.current],
      tracks: [transmitMicrophoneTrackRef.current, chain?.outputTrack],
      worklets: [microphoneNoiseGateWorkletNodeRef.current],
      contexts: [
        microphoneNoiseGateAudioContextRef.current,
        ...(chain?.contexts ?? [])
      ]
    };

    // Retire the owner before releasing resources; late completions only
    // release their own local objects.
    micDspChainRef.current = null;
    microphoneNoiseGateWorkletNodeRef.current = null;
    microphoneNoiseGateAudioContextRef.current = null;
    rawMicrophoneStreamRef.current = null;
    transmitMicrophoneTrackRef.current = null;
    voiceMicDspStatus.reset();
    releaseCaptureResources(resources);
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

      const micStreamConstraints: MediaStreamConstraints = {
        audio: getMicrophoneCaptureConstraints({
          microphoneId: devices.microphoneId,
          autoGainControl: devices.autoGainControl,
          echoCancellation: devices.echoCancellation,
          noiseSuppression: devices.noiseSuppression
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
          releaseCaptureResources({
            tracks: [chain.outputTrack],
            contexts: chain.contexts
          });
          return;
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
        let transmitTrack = chain.outputTrack;
        let transmitStream = new MediaStream([transmitTrack]);
        voiceLogger.info('mic: 48 kHz noise suppression pipeline created');

        if (noiseGateAvailability.available) {
          let audioContext: AudioContext | null = null;
          let noiseGateNode: AudioWorkletNode | null = null;
          let destination: MediaStreamAudioDestinationNode | null = null;
          let adopted = false;

          try {
            audioContext = createMicrophoneAudioContext();
            const source = audioContext.createMediaStreamSource(transmitStream);
            noiseGateNode = await createNoiseGateWorkletNode(audioContext, {
              enabled: liveDspSettingsRef.current.gateEnabled,
              thresholdDb: clampMicrophoneDecibels(
                liveDspSettingsRef.current.gateThresholdDb
              ),
              holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
            });
            if (isStale()) return;
            destination = audioContext.createMediaStreamDestination();
            destination.channelCount = 1;

            source.connect(noiseGateNode);
            noiseGateNode.connect(destination);
            await audioContext.resume();
            if (isStale()) return;

            const processedTrack = destination.stream.getAudioTracks()[0];

            if (processedTrack) {
              postNoiseGateWorkletConfig(noiseGateNode, {
                enabled: liveDspSettingsRef.current.gateEnabled,
                thresholdDb: clampMicrophoneDecibels(
                  liveDspSettingsRef.current.gateThresholdDb
                ),
                holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
              });
              microphoneNoiseGateAudioContextRef.current = audioContext;
              microphoneNoiseGateWorkletNodeRef.current = noiseGateNode;
              transmitTrack = processedTrack;
              transmitStream = destination.stream;
              adopted = true;
            } else {
              voiceLogger.warn(
                'mic: noise gate produced no track, using ungated stream'
              );
            }
          } catch (error) {
            if (isStale()) return;
            voiceLogger.error(
              'mic: noise gate worklet failed, using ungated stream',
              error
            );
            markNoiseGateWorkletUnavailable(
              'Failed to initialize the noise gate audio processor.'
            );
          } finally {
            if (!adopted) {
              releaseCaptureResources({
                streams: [destination?.stream],
                worklets: [noiseGateNode],
                contexts: [audioContext]
              });
            }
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
          releaseCaptureResources({ tracks: [transmitTrack] });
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

          cleanupMicProcessingResources();
          localAudioProducer.current?.close();

          setLocalAudioStream(undefined);
        };
      } else {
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

  return { startMicStream, cleanupMicProcessingResources };
};

export { useMicrophoneCapture };
