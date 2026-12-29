import { pauseNewStreamsByDefaultSelector } from '@/features/app/selectors';
import { store } from '@/features/store';
import { voiceLogger } from '@/helpers/browser-logger';
import { getDesktopApi } from '@/helpers/desktop-api';
import { getTRPCClient } from '@/lib/trpc';
import { supportsVibekord } from '@/lib/vibekord-connection';
import type { TRemoteUserStreamKinds } from '@/types';
import {
  type ConsumerType,
  getMediasoupKind,
  StreamKind,
  type TProducibleStreamKind,
  type TStreamQualityLayer
} from '@sharkord/shared';
import { TRPCClientError } from '@trpc/client';
import {
  type AppData,
  type Consumer,
  type Device,
  type RtpCapabilities,
  type Transport
} from 'mediasoup-client/types';
import { useCallback, useRef, useState } from 'react';
import {
  getInitialStreamPaused,
  getStoredStreamQuality,
  savePausedStreamToStorage
} from '../helpers';
import {
  CONSUME_RETRY_DELAYS_MS,
  createRetryGate,
  createTransportWatch,
  isTransportHealthy,
  REBUILD_DELAYS_MS,
  withTimeout
} from '../media-recovery';
import { createScreenPauseChoices } from '../screen-pause-policy';
import { createSendIceRecovery } from '../send-ice-recovery';
import { logScreenReceiverStats } from './screen-receiver-diagnostics';
import { monitorVideoDiagnostics } from './video-diagnostics';

const REBUILD_TIMEOUT_MS = 10_000;
// Catches a stream whose announcement never arrived.
const MISSING_STREAMS_CHECK_MS = 30_000;

const getConsumeKey = (remoteId: number, kind: StreamKind) =>
  `${remoteId}-${kind}`;

type TUseTransportParams = {
  addRemoteUserStream: (
    userId: number,
    stream: MediaStream,
    kind: TRemoteUserStreamKinds
  ) => void;
  removeRemoteUserStream: (
    userId: number,
    kind: TRemoteUserStreamKinds
  ) => void;
  addExternalStreamTrack: (
    streamId: number,
    stream: MediaStream,
    kind: StreamKind.EXTERNAL_AUDIO | StreamKind.EXTERNAL_VIDEO
  ) => void;
  removeExternalStreamTrack: (
    streamId: number,
    kind: StreamKind.EXTERNAL_AUDIO | StreamKind.EXTERNAL_VIDEO
  ) => void;
  setRemoteConsumerType: (
    remoteId: number,
    kind: StreamKind,
    consumerType: ConsumerType | undefined
  ) => void;
  setRemoteStreamQualityLayers: (
    remoteId: number,
    kind: StreamKind,
    layers: TStreamQualityLayer[]
  ) => void;
  setRemoteStreamPaused: (
    remoteId: number,
    kind: StreamKind,
    paused: boolean
  ) => void;
  setRemoteStreamUnplayable: (
    remoteId: number,
    kind: StreamKind,
    unplayable: boolean
  ) => void;
  clearRemoteConsumerMetadata: () => void;
  isStreamHidden: (remoteId: number, kind: StreamKind) => boolean;
  onVisibilityMissed: (remoteId: number, kind: StreamKind) => void;
};

const useTransports = ({
  addRemoteUserStream,
  removeRemoteUserStream,
  addExternalStreamTrack,
  removeExternalStreamTrack,
  setRemoteConsumerType,
  setRemoteStreamQualityLayers,
  setRemoteStreamPaused,
  setRemoteStreamUnplayable,
  clearRemoteConsumerMetadata,
  isStreamHidden,
  onVisibilityMissed
}: TUseTransportParams) => {
  const producerTransport = useRef<Transport<AppData> | undefined>(undefined);
  const consumerTransport = useRef<Transport<AppData> | undefined>(undefined);
  const consumers = useRef<{
    [userId: number]: {
      [kind: string]: Consumer<AppData>;
    };
  }>({});
  const consumerCodecs = useRef<Map<string, string>>(new Map());
  // Keyed operations belong to one transport, so an operation left over from a
  // replaced transport cannot block or release its successor.
  const consumeOperationsInProgress = useRef<Map<string, Transport<AppData>>>(
    new Map()
  );
  const consumeAgain = useRef<Set<string>>(new Set());
  const failedConsumes = useRef<Map<string, [number, StreamKind]>>(new Map());
  const unplayableStreams = useRef<Set<string>>(new Set());
  const endedConsumers = useRef<WeakSet<Consumer<AppData>>>(new WeakSet());
  const interruptedScreens = useRef<Set<number>>(new Set());
  const receiveTransportLost = useRef(false);
  const lastMissingStreamsCheck = useRef(-Infinity);
  const screenPauseChoices = useRef(createScreenPauseChoices());
  const setScreenPauseChoice = useCallback(
    (remoteId: number, paused: boolean) => {
      screenPauseChoices.current.set(remoteId, paused);
    },
    []
  );

  const sessionGeneration = useRef(0);
  const sendDevice = useRef<Device | undefined>(undefined);
  const sendRebuildGate = useRef(createRetryGate(REBUILD_DELAYS_MS));
  const receiveRebuildGate = useRef(createRetryGate(REBUILD_DELAYS_MS));
  const consumeRetryGate = useRef(createRetryGate(CONSUME_RETRY_DELAYS_MS));
  const receiveWatch = useRef(createTransportWatch());
  const [isMediaHealthy, setIsMediaHealthy] = useState(true);

  const updateMediaHealth = useCallback(() => {
    setIsMediaHealthy(
      isTransportHealthy(producerTransport.current) &&
        isTransportHealthy(consumerTransport.current)
    );
  }, []);

  const createProducerTransport = useCallback(
    async (device: Device) => {
      const generation = sessionGeneration.current;
      sendDevice.current = device;
      voiceLogger.info('producer transport: creating');

      const trpc = getTRPCClient();

      try {
        const params = await trpc.voice.createProducerTransport.mutate();

        voiceLogger.info('producer transport: created', {
          transportId: params.id,
          iceCandidates: params.iceCandidates.length
        });

        if (generation !== sessionGeneration.current)
          throw new Error('Voice session replaced');
        const transport = device.createSendTransport(params);
        producerTransport.current = transport;
        const isCurrent = () =>
          generation === sessionGeneration.current &&
          producerTransport.current === transport &&
          !transport.closed;
        const recovery = supportsVibekord('voice-ice-restart-v1')
          ? createSendIceRecovery({
              current: isCurrent,
              restart: async () => {
                const iceParameters =
                  await trpc.voice.restartProducerIce.mutate({
                    transportId: transport.id
                  });
                if (isCurrent()) await transport.restartIce({ iceParameters });
              },
              close: () => {
                transport.close();
                if (producerTransport.current === transport)
                  producerTransport.current = undefined;
              },
              log: (attempt) =>
                voiceLogger.warn('producer transport: ice recovery', {
                  attempt
                })
            })
          : undefined;
        transport.observer.once('close', () => recovery?.dispose());

        transport.on(
          'connect',
          async ({ dtlsParameters }, callback, errback) => {
            voiceLogger.info('producer transport: dtls connect requested', {
              role: dtlsParameters.role
            });

            try {
              if (!isCurrent()) throw new Error('Voice transport replaced');
              await trpc.voice.connectProducerTransport.mutate({
                transportId: transport.id,
                dtlsParameters
              });

              callback();
            } catch (error) {
              errback(error as Error);
              voiceLogger.error(
                'producer transport: dtls connect failed',
                error
              );
            }
          }
        );

        transport.on('connectionstatechange', (state) => {
          voiceLogger.info('producer transport: connection state changed', {
            transportId: params.id,
            state
          });

          if (producerTransport.current !== transport) return;
          recovery?.update(state);
          if (state === 'connected') sendRebuildGate.current.reset();
          if (state === 'failed' && !recovery) {
            voiceLogger.error(
              'producer transport: ice failed, closing',
              new Error(`connection state ${state}`)
            );
            transport.close();
            if (producerTransport.current === transport)
              producerTransport.current = undefined;
          } else if (state === 'closed') {
            voiceLogger.info('producer transport: closed', {
              transportId: params.id
            });
            producerTransport.current = undefined;
          }
          updateMediaHealth();
        });

        transport.on('icecandidateerror', (error) => {
          voiceLogger.warn('producer transport: ice candidate error', {
            transportId: params.id,
            address: error.address,
            port: error.port,
            errorCode: error.errorCode,
            errorText: error.errorText
          });
        });

        transport.on(
          'produce',
          async ({ rtpParameters, appData }, callback, errback) => {
            voiceLogger.info('producer transport: producing track', {
              kind: (appData as { kind: StreamKind }).kind,
              codec: rtpParameters.codecs[0]?.mimeType,
              encodings: rtpParameters.encodings?.length ?? 0
            });

            const { kind, qualityLayers } = appData as {
              kind: TProducibleStreamKind;
              qualityLayers?: TStreamQualityLayer[];
            };

            if (!isCurrent()) {
              errback(new Error('Voice transport replaced'));
              return;
            }

            try {
              const producerId = await trpc.voice.produce.mutate({
                transportId: transport.id,
                kind,
                rtpParameters,
                qualityLayers
              });

              voiceLogger.info('producer transport: track produced', {
                transportId: params.id,
                kind,
                producerId
              });

              if (!isCurrent()) throw new Error('Voice transport replaced');
              callback({ id: producerId });
            } catch (error) {
              if (error instanceof TRPCClientError) {
                if (error.data.code === 'FORBIDDEN') {
                  voiceLogger.warn('producer transport: produce denied', {
                    kind
                  });
                  errback(
                    new Error(
                      `You don't have permission to ${kind} in this channel`
                    )
                  );

                  return;
                }
              }

              voiceLogger.error('producer transport: produce failed', error, {
                kind
              });
              errback(error as Error);
            }
          }
        );
      } catch (error) {
        voiceLogger.error('producer transport: create failed', error);
        throw error;
      }
    },
    [updateMediaHealth]
  );

  const createConsumerTransport = useCallback(
    async (device: Device) => {
      const generation = sessionGeneration.current;
      voiceLogger.info('consumer transport: creating');

      const trpc = getTRPCClient();

      const params = await trpc.voice.createConsumerTransport.mutate();

      voiceLogger.info('consumer transport: created', {
        transportId: params.id,
        iceCandidates: params.iceCandidates.length
      });

      if (generation !== sessionGeneration.current)
        throw new Error('Voice session replaced');

      const transport = device.createRecvTransport(params);
      const previous = consumerTransport.current;

      consumerTransport.current = transport;
      receiveTransportLost.current = false;
      if (previous && !previous.closed) previous.close();

      transport.on('connect', async ({ dtlsParameters }, callback, errback) => {
        voiceLogger.info('consumer transport: dtls connect requested', {
          role: dtlsParameters.role
        });

        try {
          if (consumerTransport.current !== transport)
            throw new Error('Voice transport replaced');
          await trpc.voice.connectConsumerTransport.mutate({ dtlsParameters });

          callback();
        } catch (error) {
          errback(error as Error);
          voiceLogger.error('consumer transport: dtls connect failed', error);
          // the server has no usable peer for this transport anymore
          if (consumerTransport.current === transport)
            receiveTransportLost.current = true;
        }
      });

      transport.on('connectionstatechange', (state) => {
        voiceLogger.info('consumer transport: connection state changed', {
          transportId: params.id,
          state
        });

        if (consumerTransport.current !== transport) return;
        if (state === 'connected') receiveRebuildGate.current.reset();
        updateMediaHealth();
      });

      transport.on('icecandidateerror', (error) => {
        voiceLogger.warn('consumer transport: ice candidate error', {
          transportId: params.id,
          address: error.address,
          port: error.port,
          errorCode: error.errorCode,
          errorText: error.errorText
        });
      });
    },
    [updateMediaHealth]
  );

  const consumeRef = useRef<
    | ((
        remoteId: number,
        kind: StreamKind,
        rtpCapabilities: RtpCapabilities
      ) => Promise<void>)
    | undefined
  >(undefined);

  const consume = useCallback(
    async (
      remoteId: number,
      kind: StreamKind,
      rtpCapabilities: RtpCapabilities
    ) => {
      const transport = consumerTransport.current;

      // the rebuilt transport picks up every current producer
      if (!transport || transport.closed) {
        voiceLogger.warn('consumer: skipped, no consumer transport', {
          remoteId,
          kind
        });
        return;
      }

      const operationKey = getConsumeKey(remoteId, kind);

      if (consumeOperationsInProgress.current.get(operationKey) === transport) {
        voiceLogger.info('consumer: queued, consume already in progress', {
          remoteId,
          kind
        });
        // the running operation may still refer to a replaced producer
        consumeAgain.current.add(operationKey);
        return;
      }

      consumeOperationsInProgress.current.set(operationKey, transport);
      consumeAgain.current.delete(operationKey);
      failedConsumes.current.delete(operationKey);
      unplayableStreams.current.delete(operationKey);

      setRemoteStreamUnplayable(remoteId, kind, false);

      try {
        voiceLogger.info('consumer: consuming', { remoteId, kind });

        const trpc = getTRPCClient();
        const pauseNewStreamsByDefault = pauseNewStreamsByDefaultSelector(
          store.getState()
        );
        // A genuinely new screen uses the viewer's current default; replacing
        // a still-live consumer must not undo their manual pause/play choice.
        let paused: boolean;
        if (kind === StreamKind.SCREEN) {
          const previous = consumers.current[remoteId]?.[StreamKind.SCREEN];
          paused = screenPauseChoices.current.begin(
            remoteId,
            pauseNewStreamsByDefault,
            interruptedScreens.current.delete(remoteId) ||
              (!!previous && !previous.closed)
          );
          savePausedStreamToStorage(remoteId, kind, paused);
        } else {
          // A screen's audio is never resumed before its video is usable.
          paused =
            kind === StreamKind.SCREEN_AUDIO ||
            getInitialStreamPaused(remoteId, kind, pauseNewStreamsByDefault);
        }

        const hidden = isStreamHidden(remoteId, kind);
        const {
          producerId,
          consumerId,
          consumerKind,
          consumerRtpParameters,
          consumerType,
          qualityLayers
        } = await trpc.voice.consume.mutate({
          kind,
          remoteId,
          rtpCapabilities,
          paused: paused || hidden
        });

        voiceLogger.info('consumer: parameters received', {
          remoteId,
          producerId,
          consumerId,
          consumerKind,
          consumerType,
          qualityLayers: qualityLayers.length,
          codecs: consumerRtpParameters.codecs.map(
            ({ mimeType, parameters }) => ({
              mimeType,
              parameters
            })
          )
        });

        if (consumerTransport.current !== transport || transport.closed)
          throw new Error('Voice transport replaced');

        if (!consumers.current[remoteId]) {
          consumers.current[remoteId] = {};
        }

        const existingConsumer = consumers.current[remoteId][consumerKind];

        if (existingConsumer && !existingConsumer.closed) {
          voiceLogger.info('consumer: replacing existing consumer', {
            remoteId,
            kind
          });

          existingConsumer.close();
          delete consumers.current[remoteId][consumerKind];
        }

        const newConsumer = await transport.consume({
          id: consumerId,
          producerId: producerId,
          kind: getMediasoupKind(consumerKind),
          rtpParameters: consumerRtpParameters
        });

        const desktop = getDesktopApi();
        if (kind === StreamKind.SCREEN || kind === StreamKind.EXTERNAL_VIDEO) {
          monitorVideoDiagnostics(newConsumer, 'receiver');
        }
        if (kind === StreamKind.SCREEN && desktop?.captureDiagnostics) {
          logScreenReceiverStats(newConsumer, remoteId);
        }

        voiceLogger.info('consumer: created', {
          transportId: transport.id,
          producerId,
          remoteId,
          kind,
          consumerId: newConsumer.id,
          codec: newConsumer.rtpParameters.codecs[0]?.mimeType
        });

        const cleanupEvents = [
          'transportclose',
          'trackended',
          '@close',
          'close'
        ];

        cleanupEvents.forEach((event) => {
          // @ts-expect-error - YOLO
          newConsumer?.on(event, () => {
            const current = consumers.current[remoteId]?.[consumerKind];
            if (current && current !== newConsumer) return;

            voiceLogger.info('consumer: cleanup event', {
              event,
              remoteId,
              kind
            });

            if (
              kind === StreamKind.EXTERNAL_VIDEO ||
              kind === StreamKind.EXTERNAL_AUDIO
            ) {
              removeExternalStreamTrack(remoteId, kind);
            } else {
              removeRemoteUserStream(remoteId, kind);
            }

            if (consumers.current[remoteId]?.[consumerKind]) {
              delete consumers.current[remoteId][consumerKind];
            }

            consumerCodecs.current.delete(`${remoteId}-${kind}`);

            setRemoteConsumerType(remoteId, kind, undefined);
            setRemoteStreamQualityLayers(remoteId, kind, []);
            setRemoteStreamPaused(remoteId, kind, false);
          });
        });

        consumers.current[remoteId][consumerKind] = newConsumer;

        setRemoteConsumerType(remoteId, kind, consumerType);
        setRemoteStreamQualityLayers(remoteId, kind, qualityLayers);
        setRemoteStreamPaused(remoteId, kind, paused);

        // it changed while there was no consumer to pause or resume yet
        if (isStreamHidden(remoteId, kind) !== hidden) {
          onVisibilityMissed(remoteId, kind);
        }

        const codecKey = `${remoteId}-${kind}`;

        const negotiatedCodec =
          newConsumer.rtpParameters?.codecs?.[0]?.mimeType;

        if (negotiatedCodec) {
          consumerCodecs.current.set(codecKey, negotiatedCodec);
        }

        if (
          consumerType === 'simulcast' &&
          (kind === StreamKind.VIDEO ||
            kind === StreamKind.SCREEN ||
            kind === StreamKind.EXTERNAL_VIDEO)
        ) {
          const quality = getStoredStreamQuality(remoteId, kind, qualityLayers);

          if (quality.mode === 'layer') {
            await trpc.voice.setConsumerQuality.mutate({
              remoteId,
              kind,
              quality
            });
          }
        }

        const stream = new MediaStream();

        stream.addTrack(newConsumer.track);

        if (
          kind === StreamKind.EXTERNAL_VIDEO ||
          kind === StreamKind.EXTERNAL_AUDIO
        ) {
          addExternalStreamTrack(remoteId, stream, kind);
        } else {
          addRemoteUserStream(remoteId, stream, kind);
        }

        // Either arrival order must work. Audio starts paused, and only
        // follows the current video choice once both consumers exist.
        if (kind === StreamKind.SCREEN || kind === StreamKind.SCREEN_AUDIO) {
          const video = consumers.current[remoteId]?.[StreamKind.SCREEN];
          const audio = consumers.current[remoteId]?.[StreamKind.SCREEN_AUDIO];
          if (video && !video.closed && audio && !audio.closed) {
            const desired = () =>
              screenPauseChoices.current.audioPaused(remoteId, !video.closed);
            try {
              let appliedPaused: boolean | undefined;
              if (kind === StreamKind.SCREEN_AUDIO) appliedPaused = true;
              let audioPaused = desired();
              // Reconcile a manual pause/play made while the resume RPC was
              // in flight. Do not apply a stale result to a replacement.
              do {
                if (audioPaused === appliedPaused) break;
                await trpc.voice.setConsumerPaused.mutate({
                  remoteId,
                  kind: StreamKind.SCREEN_AUDIO,
                  paused: audioPaused
                });
                if (
                  consumers.current[remoteId]?.[StreamKind.SCREEN_AUDIO] !==
                    audio ||
                  consumers.current[remoteId]?.[StreamKind.SCREEN] !== video
                )
                  break;
                if (audioPaused === desired()) {
                  setRemoteStreamPaused(
                    remoteId,
                    StreamKind.SCREEN_AUDIO,
                    audioPaused
                  );
                  break;
                }
                appliedPaused = audioPaused;
                audioPaused = desired();
              } while (!audio.closed && !video.closed);
            } catch {
              // Audio reconciliation must not discard an otherwise valid video.
              voiceLogger.warn(
                'consumer: screen audio pause synchronization failed',
                { remoteId }
              );
            }
          }
        }
      } catch (error) {
        voiceLogger.error('consumer: consume failed', error, {
          remoteId,
          kind
        });

        if (
          error instanceof TRPCClientError &&
          error.data?.code === 'PRECONDITION_FAILED'
        ) {
          voiceLogger.warn('consumer: incompatible receive capabilities', {
            remoteId,
            kind,
            codecs: rtpCapabilities.codecs
              ?.filter((codec) => codec.kind === 'video')
              .map(({ mimeType, parameters }) => ({ mimeType, parameters }))
          });
          unplayableStreams.current.add(operationKey);
          setRemoteStreamUnplayable(remoteId, kind, true);
        } else if (consumerTransport.current === transport) {
          const missing =
            error instanceof TRPCClientError &&
            error.data?.code === 'NOT_FOUND';

          if (missing && error.message.includes('transport')) {
            receiveTransportLost.current = true;
          } else if (!missing) {
            failedConsumes.current.set(operationKey, [remoteId, kind]);
          }
        }
      } finally {
        if (
          consumeOperationsInProgress.current.get(operationKey) === transport
        ) {
          consumeOperationsInProgress.current.delete(operationKey);
          if (consumeAgain.current.delete(operationKey))
            void consumeRef.current?.(remoteId, kind, rtpCapabilities);
        }
      }
    },
    [
      addRemoteUserStream,
      removeRemoteUserStream,
      addExternalStreamTrack,
      removeExternalStreamTrack,
      setRemoteConsumerType,
      setRemoteStreamQualityLayers,
      setRemoteStreamPaused,
      setRemoteStreamUnplayable,
      isStreamHidden,
      onVisibilityMissed
    ]
  );

  consumeRef.current = consume;

  const consumeExistingProducers = useCallback(
    async (
      rtpCapabilities: RtpCapabilities,
      externalStreamTracks?: {
        [streamId: number]: { audio?: boolean; video?: boolean };
      }
    ) => {
      voiceLogger.info('session: consuming existing producers');

      const trpc = getTRPCClient();

      try {
        const {
          remoteAudioIds,
          remoteScreenIds,
          remoteScreenAudioIds,
          remoteVideoIds,
          remoteExternalStreamIds
        } = await trpc.voice.getProducers.query();

        voiceLogger.info('session: existing producers received', {
          remoteAudioIds,
          remoteVideoIds,
          remoteScreenIds,
          remoteScreenAudioIds,
          remoteExternalStreamIds
        });

        // voices first and at once, so a large call is audible immediately
        await Promise.all(
          remoteAudioIds.map((remoteId) =>
            consume(remoteId, StreamKind.AUDIO, rtpCapabilities)
          )
        );

        for (const remoteId of remoteVideoIds) {
          await consume(remoteId, StreamKind.VIDEO, rtpCapabilities);
        }

        for (const remoteId of remoteScreenIds) {
          await consume(remoteId, StreamKind.SCREEN, rtpCapabilities);
        }

        for (const remoteId of remoteScreenAudioIds) {
          await consume(remoteId, StreamKind.SCREEN_AUDIO, rtpCapabilities);
        }

        for (const streamId of remoteExternalStreamIds) {
          const tracks = externalStreamTracks?.[streamId];

          if (tracks?.audio !== false) {
            await consume(streamId, StreamKind.EXTERNAL_AUDIO, rtpCapabilities);
          }

          if (tracks?.video !== false) {
            await consume(streamId, StreamKind.EXTERNAL_VIDEO, rtpCapabilities);
          }
        }
      } catch (error) {
        voiceLogger.error(
          'session: consuming existing producers failed',
          error
        );
      }
    },
    [consume]
  );

  const getConsumerCodec = useCallback(
    (remoteId: number, kind: StreamKind): string | undefined => {
      return consumerCodecs.current.get(`${remoteId}-${kind}`);
    },
    []
  );

  const isConsuming = useCallback((remoteId: number, kind: StreamKind) => {
    const consumer = consumers.current[remoteId]?.[kind];

    return (
      !!consumer && !consumer.closed && !endedConsumers.current.has(consumer)
    );
  }, []);

  // Returns false for a late event about a producer that was already replaced.
  const markProducerClosed = useCallback(
    (remoteId: number, kind: StreamKind, producerId: string | undefined) => {
      const consumer = consumers.current[remoteId]?.[kind];

      if (!consumer) return true;
      if (producerId && consumer.producerId !== producerId) return false;

      endedConsumers.current.add(consumer);
      return true;
    },
    []
  );

  const markUserLeft = useCallback((remoteId: number) => {
    Object.values(consumers.current[remoteId] ?? {}).forEach((consumer) =>
      endedConsumers.current.add(consumer)
    );
  }, []);

  const consumeMissingStreams = useCallback(
    async (rtpCapabilities: RtpCapabilities) => {
      const failed = [...failedConsumes.current.values()];
      const producers = await getTRPCClient().voice.getProducers.query();
      const expected: [number[], StreamKind][] = [
        [producers.remoteAudioIds, StreamKind.AUDIO],
        [producers.remoteVideoIds, StreamKind.VIDEO],
        [producers.remoteScreenIds, StreamKind.SCREEN],
        [producers.remoteScreenAudioIds, StreamKind.SCREEN_AUDIO]
      ];

      failedConsumes.current.clear();

      for (const [remoteIds, kind] of expected) {
        for (const remoteId of remoteIds) {
          const key = getConsumeKey(remoteId, kind);

          if (
            isConsuming(remoteId, kind) ||
            unplayableStreams.current.has(key) ||
            consumeOperationsInProgress.current.has(key)
          )
            continue;

          voiceLogger.warn('consumer: retrying missing stream', {
            remoteId,
            kind
          });
          await consume(remoteId, kind, rtpCapabilities);
        }
      }

      // External streams do not announce which of their tracks exist.
      for (const [remoteId, kind] of failed) {
        if (
          (kind === StreamKind.EXTERNAL_AUDIO ||
            kind === StreamKind.EXTERNAL_VIDEO) &&
          producers.remoteExternalStreamIds.includes(remoteId) &&
          !isConsuming(remoteId, kind)
        )
          await consume(remoteId, kind, rtpCapabilities);
      }
    },
    [consume, isConsuming]
  );

  // Hearing others must never depend on a single request or on one unbroken
  // network path: rebuild a lost transport and fetch whatever is missing.
  const reconcileReceiving = useCallback(
    async (rtpCapabilities: RtpCapabilities) => {
      const device = sendDevice.current;

      if (!device) return;

      const transport = consumerTransport.current;

      if (
        receiveTransportLost.current ||
        receiveWatch.current.needsRebuild(transport)
      ) {
        if (!receiveRebuildGate.current.take()) return;

        voiceLogger.warn('consumer transport: rebuilding');

        Object.entries(consumers.current).forEach(([remoteId, kinds]) => {
          const screen = kinds[StreamKind.SCREEN];
          if (screen && !endedConsumers.current.has(screen))
            interruptedScreens.current.add(Number(remoteId));
        });

        await withTimeout(createConsumerTransport(device), REBUILD_TIMEOUT_MS);
        failedConsumes.current.clear();
        lastMissingStreamsCheck.current = performance.now();
        await consumeExistingProducers(rtpCapabilities);
        updateMediaHealth();
        return;
      }

      const checkDue =
        performance.now() - lastMissingStreamsCheck.current >=
        MISSING_STREAMS_CHECK_MS;

      if (failedConsumes.current.size === 0) consumeRetryGate.current.reset();
      if (
        !checkDue &&
        (failedConsumes.current.size === 0 || !consumeRetryGate.current.take())
      )
        return;

      lastMissingStreamsCheck.current = performance.now();
      await withTimeout(
        consumeMissingStreams(rtpCapabilities),
        REBUILD_TIMEOUT_MS
      );
    },
    [
      createConsumerTransport,
      consumeExistingProducers,
      consumeMissingStreams,
      updateMediaHealth
    ]
  );

  // Returns true once a fresh, empty send transport exists. The caller restores
  // the microphone; stopped camera and screen captures are not resumed.
  const reconcileSending = useCallback(async () => {
    const device = sendDevice.current;
    if (
      !device ||
      (producerTransport.current && !producerTransport.current.closed) ||
      !sendRebuildGate.current.take()
    )
      return false;
    await withTimeout(createProducerTransport(device), REBUILD_TIMEOUT_MS);
    updateMediaHealth();
    return true;
  }, [createProducerTransport, updateMediaHealth]);

  const cleanupTransports = useCallback(() => {
    sessionGeneration.current++;
    sendDevice.current = undefined;
    sendRebuildGate.current.reset();
    receiveRebuildGate.current.reset();
    consumeRetryGate.current.reset();
    failedConsumes.current.clear();
    unplayableStreams.current.clear();
    consumeAgain.current.clear();
    interruptedScreens.current.clear();
    receiveTransportLost.current = false;
    lastMissingStreamsCheck.current = -Infinity;
    voiceLogger.info('session: cleaning up transports');

    Object.values(consumers.current).forEach((userConsumers) => {
      Object.values(userConsumers).forEach((consumer) => {
        if (!consumer.closed) {
          consumer.close();
        }
      });
    });

    consumers.current = {};
    consumerCodecs.current.clear();

    clearRemoteConsumerMetadata();

    consumeOperationsInProgress.current.clear();
    screenPauseChoices.current.clear();

    if (producerTransport.current && !producerTransport.current.closed) {
      producerTransport.current.close();
    }

    producerTransport.current = undefined;

    if (consumerTransport.current && !consumerTransport.current.closed) {
      consumerTransport.current.close();
    }

    consumerTransport.current = undefined;

    voiceLogger.info('session: transports cleanup complete');
  }, [clearRemoteConsumerMetadata]);

  return {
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
  };
};

export { useTransports };
