import { voiceLogger } from '@/helpers/browser-logger';
import {
  readSenderSample,
  summarizeSenderInterval,
  type TSenderDiagnostics
} from '@/helpers/stream-diagnostics';
import type { AppData, Producer, Transport } from 'mediasoup-client/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createReceiveLossCounter, selectedCandidate } from '../packet-health';
import { readMediaStats } from '../read-media-stats';
import { createStatsPollGate } from './stats-poll-gate';

export type TransportStats = {
  bytesReceived: number;
  bytesSent: number;
  packetsReceived: number;
  packetsSent: number;
  packetsLost: number;
  rtt: number;
  jitter: number;
  timestamp: number;
};

export type ScreenShareStats = {
  codec: string;
  encoderImplementation: string;
  codecParameters?: string;
  powerEfficientEncoder?: boolean;
  captureFrameRate?: number;
  averageEncodeTimeMs?: number;
  width: number;
  height: number;
  frameRate: number;
  bitrate: number;
  packetsSent: number;
  bytesSent: number;
  keyFramesEncoded: number;
  framesEncoded: number;
  qualityLimitationReason: string;
  simulcast: boolean;
  layers: ScreenShareLayerStats[];
  timestamp: number;
  diagnostics?: TSenderDiagnostics;
};

export type ScreenShareLayerStats = {
  id: string;
  rid: string;
  codec: string;
  width: number;
  height: number;
  frameRate: number;
  bitrate: number;
  packetsSent: number;
  bytesSent: number;
  keyFramesEncoded: number;
  framesEncoded: number;
  qualityLimitationReason: string;
};

type ParsedScreenShareStats = Omit<ScreenShareStats, 'bitrate' | 'layers'> & {
  layers: Omit<ScreenShareLayerStats, 'bitrate'>[];
};

export type TransportStatsData = {
  producer: TransportStats | null;
  consumer: TransportStats | null;
  screenShare: ScreenShareStats | null;
  totalBytesReceived: number;
  totalBytesSent: number;
  currentBitrateSent: number;
  currentBitrateReceived: number;
};

const useTransportStats = () => {
  const [stats, setStats] = useState<TransportStatsData>({
    producer: null,
    consumer: null,
    screenShare: null,
    totalBytesReceived: 0,
    totalBytesSent: 0,
    currentBitrateSent: 0,
    currentBitrateReceived: 0
  });

  const receiveLossRef = useRef(createReceiveLossCounter());
  const pollGateRef = useRef(createStatsPollGate());
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const intervalMsRef = useRef(1000);
  const subscriberCountRef = useRef(0);
  const producerTransportRef = useRef<Transport | null>(null);
  const consumerTransportRef = useRef<Transport | null>(null);
  const screenShareProducerRef = useRef<Producer<AppData> | null>(null);
  const previousDiagnosticRef = useRef<{
    producer: Producer<AppData>;
    track: MediaStreamTrack | null;
    sample: ReturnType<typeof readSenderSample>;
  } | null>(null);
  const previousStatsRef = useRef<{
    producer: TransportStats | null;
    consumer: TransportStats | null;
  }>({
    producer: null,
    consumer: null
  });
  const previousScreenShareStatsRef = useRef<{
    bytesSent: number;
    layerBytesSent: Map<string, number>;
    timestamp: number;
  } | null>(null);

  const parseTransportStats = useCallback(
    (
      statsReport: RTCStatsReport,
      isProducer: boolean
    ): TransportStats | null => {
      let bytesReceived = 0;
      let bytesSent = 0;
      let packetsReceived = 0;
      let packetsSent = 0;
      const timestamp = Date.now();
      const packetsLost = isProducer
        ? 0
        : receiveLossRef.current(statsReport.values(), timestamp);
      const pair = selectedCandidate([...statsReport.values()]);
      const rtt =
        typeof pair?.currentRoundTripTime === 'number'
          ? pair.currentRoundTripTime * 1000
          : 0;
      let jitter = 0;

      for (const stat of statsReport.values()) {
        if (stat.type === 'outbound-rtp' && isProducer) {
          bytesSent += stat.bytesSent || 0;
          packetsSent += stat.packetsSent || 0;
        } else if (stat.type === 'inbound-rtp' && !isProducer) {
          bytesReceived += stat.bytesReceived || 0;
          packetsReceived += stat.packetsReceived || 0;
          jitter = Math.max(jitter, stat.jitter || 0);
        }
      }

      return {
        bytesReceived,
        bytesSent,
        packetsReceived,
        packetsSent,
        packetsLost,
        rtt,
        jitter,
        timestamp
      };
    },
    []
  );

  const parseScreenShareStats = useCallback(
    (statsReport: RTCStatsReport): ParsedScreenShareStats | null => {
      let codec = '';
      let encoderImplementation = '';
      let codecParameters: string | undefined;
      let powerEfficientEncoder: boolean | undefined;
      let captureFrameRate: number | undefined;
      let averageEncodeTimeMs: number | undefined;
      let width = 0;
      let height = 0;
      let frameRate = 0;
      let packetsSent = 0;
      let bytesSent = 0;
      let keyFramesEncoded = 0;
      let framesEncoded = 0;
      let qualityLimitationReason = 'none';

      const codecMap = new Map<string, string>();
      const codecParametersMap = new Map<string, string>();
      const layers: Omit<ScreenShareLayerStats, 'bitrate'>[] = [];

      for (const stat of statsReport.values()) {
        if (stat.type === 'codec') {
          codecMap.set(stat.id, stat.mimeType || '');
          if (typeof stat.sdpFmtpLine === 'string') {
            codecParametersMap.set(stat.id, stat.sdpFmtpLine);
          }
        }
        if (
          stat.type === 'media-source' &&
          stat.kind === 'video' &&
          typeof stat.framesPerSecond === 'number'
        ) {
          captureFrameRate = stat.framesPerSecond;
        }
      }

      for (const stat of statsReport.values()) {
        if (stat.type === 'outbound-rtp' && stat.kind === 'video') {
          const layerBytesSent = stat.bytesSent || 0;
          const layerPacketsSent = stat.packetsSent || 0;
          const layerFrameRate = stat.framesPerSecond || 0;
          const layerWidth = stat.frameWidth || 0;
          const layerHeight = stat.frameHeight || 0;
          const layerKeyFramesEncoded = stat.keyFramesEncoded || 0;
          const layerFramesEncoded = stat.framesEncoded || 0;
          const layerQualityLimitationReason =
            stat.qualityLimitationReason || 'none';
          const layerCodec =
            stat.codecId && codecMap.has(stat.codecId)
              ? codecMap.get(stat.codecId)!
              : '';

          bytesSent += layerBytesSent;
          packetsSent += layerPacketsSent;
          frameRate = Math.max(frameRate, layerFrameRate);
          width = Math.max(width, layerWidth);
          height = Math.max(height, layerHeight);
          keyFramesEncoded += layerKeyFramesEncoded;
          framesEncoded += layerFramesEncoded;

          if (layerQualityLimitationReason !== 'none') {
            qualityLimitationReason = layerQualityLimitationReason;
          }

          if (!encoderImplementation && stat.encoderImplementation) {
            encoderImplementation = stat.encoderImplementation;
          }
          if (typeof stat.powerEfficientEncoder === 'boolean') {
            powerEfficientEncoder = stat.powerEfficientEncoder;
          }
          if (
            typeof stat.totalEncodeTime === 'number' &&
            layerFramesEncoded > 0
          ) {
            averageEncodeTimeMs =
              (stat.totalEncodeTime * 1000) / layerFramesEncoded;
          }

          if (stat.codecId && codecMap.has(stat.codecId)) {
            codec = codecMap.get(stat.codecId)!;
            codecParameters = codecParametersMap.get(stat.codecId);
          }

          layers.push({
            id: stat.id,
            rid: stat.rid || stat.id,
            codec: layerCodec,
            width: layerWidth,
            height: layerHeight,
            frameRate: layerFrameRate,
            packetsSent: layerPacketsSent,
            bytesSent: layerBytesSent,
            keyFramesEncoded: layerKeyFramesEncoded,
            framesEncoded: layerFramesEncoded,
            qualityLimitationReason: layerQualityLimitationReason
          });
        }
      }

      if (!width && !height && !bytesSent) {
        return null;
      }

      return {
        codec,
        encoderImplementation,
        codecParameters,
        powerEfficientEncoder,
        captureFrameRate,
        averageEncodeTimeMs,
        width,
        height,
        frameRate,
        packetsSent,
        bytesSent,
        keyFramesEncoded,
        framesEncoded,
        qualityLimitationReason,
        simulcast: layers.length > 1,
        layers,
        timestamp: Date.now()
      };
    },
    []
  );

  const collectStats = useCallback(async () => {
    if (subscriberCountRef.current === 0) return;

    if (!producerTransportRef.current && !consumerTransportRef.current) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }

      voiceLogger.info('stats: monitoring stopped', {
        reason: 'transports closed'
      });
      return;
    }

    const poll = pollGateRef.current.begin();
    if (!poll) return;

    try {
      let producerStats: TransportStats | null = null;
      let consumerStats: TransportStats | null = null;

      if (producerTransportRef.current) {
        try {
          const producerStatsReport = await readMediaStats(
            producerTransportRef.current
          );
          if (!poll.isCurrent()) return;

          producerStats = parseTransportStats(producerStatsReport, true);
        } catch {
          if (!poll.isCurrent()) return;
          if (producerTransportRef.current?.closed)
            producerTransportRef.current = null;
        }
      }

      if (consumerTransportRef.current) {
        try {
          const consumerStatsReport = await readMediaStats(
            consumerTransportRef.current
          );
          if (!poll.isCurrent()) return;

          consumerStats = parseTransportStats(consumerStatsReport, false);
        } catch {
          if (!poll.isCurrent()) return;
          if (consumerTransportRef.current?.closed)
            consumerTransportRef.current = null;
        }
      }

      let screenShareStatsResult: ScreenShareStats | null = null;
      const screenProducer = screenShareProducerRef.current;

      if (screenProducer && !screenProducer.closed) {
        const track = screenProducer.track;
        try {
          const screenShareReport = await readMediaStats(screenProducer);
          // Ignore a pending report if the producer or source changed.
          if (
            !poll.isCurrent() ||
            screenShareProducerRef.current !== screenProducer ||
            screenProducer.closed ||
            screenProducer.track !== track
          )
            return;
          const sample = readSenderSample(screenShareReport);
          const previous = previousDiagnosticRef.current;
          const sameSource =
            previous?.producer === screenProducer && previous.track === track;
          const diagnostics = summarizeSenderInterval(
            sameSource ? (previous?.sample ?? null) : null,
            sample
          );
          if (
            !sameSource ||
            !sample ||
            !previous?.sample ||
            sample.at > previous.sample.at
          ) {
            previousDiagnosticRef.current = {
              producer: screenProducer,
              track,
              sample
            };
          }
          const parsed = parseScreenShareStats(screenShareReport);

          if (parsed) {
            let screenShareBitrate = 0;
            const prev = previousScreenShareStatsRef.current;

            if (prev && parsed.bytesSent > prev.bytesSent) {
              const timeDelta = (parsed.timestamp - prev.timestamp) / 1000;

              if (timeDelta > 0) {
                screenShareBitrate =
                  (parsed.bytesSent - prev.bytesSent) / timeDelta;
              }
            }

            const layerBytesSent = new Map<string, number>();
            const layers = parsed.layers.map((layer) => {
              let layerBitrate = 0;

              if (prev) {
                const previousBytesSent = prev.layerBytesSent.get(layer.id);
                const timeDelta = (parsed.timestamp - prev.timestamp) / 1000;

                if (
                  previousBytesSent !== undefined &&
                  layer.bytesSent > previousBytesSent &&
                  timeDelta > 0
                ) {
                  layerBitrate =
                    (layer.bytesSent - previousBytesSent) / timeDelta;
                }
              }

              layerBytesSent.set(layer.id, layer.bytesSent);

              return {
                ...layer,
                bitrate: layerBitrate
              };
            });

            previousScreenShareStatsRef.current = {
              bytesSent: parsed.bytesSent,
              layerBytesSent,
              timestamp: parsed.timestamp
            };

            screenShareStatsResult = {
              ...parsed,
              layers,
              bitrate: screenShareBitrate,
              diagnostics: diagnostics ?? undefined
            };
          }
        } catch {
          if (
            !poll.isCurrent() ||
            screenShareProducerRef.current !== screenProducer ||
            screenProducer.track !== track
          )
            return;
          // A transient stats failure must not permanently disable diagnostics.
          previousDiagnosticRef.current = null;
          previousScreenShareStatsRef.current = null;
        }
      } else {
        previousDiagnosticRef.current = null;
        previousScreenShareStatsRef.current = null;
      }

      if (!poll.isCurrent()) return;

      if (!producerTransportRef.current && !consumerTransportRef.current) {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }

        voiceLogger.info('stats: monitoring stopped', {
          reason: 'all transports closed'
        });
        return;
      }

      const previousProducer = previousStatsRef.current.producer;
      const previousConsumer = previousStatsRef.current.consumer;

      const bytesReceivedDelta =
        consumerStats && previousConsumer
          ? Math.max(
              0,
              consumerStats.bytesReceived - previousConsumer.bytesReceived
            )
          : 0;

      const bytesSentDelta =
        producerStats && previousProducer
          ? Math.max(0, producerStats.bytesSent - previousProducer.bytesSent)
          : 0;

      let currentBitrateSent = 0;
      let currentBitrateReceived = 0;

      if (producerStats && previousProducer && bytesSentDelta > 0) {
        const timeDeltaSent =
          (producerStats.timestamp - previousProducer.timestamp) / 1000;

        if (timeDeltaSent > 0) {
          currentBitrateSent = bytesSentDelta / timeDeltaSent;
        }
      }

      if (consumerStats && previousConsumer && bytesReceivedDelta > 0) {
        const timeDeltaReceived =
          (consumerStats.timestamp - previousConsumer.timestamp) / 1000;

        if (timeDeltaReceived > 0) {
          currentBitrateReceived = bytesReceivedDelta / timeDeltaReceived;
        }
      }

      setStats((prev) => ({
        producer: producerStats,
        consumer: consumerStats,
        screenShare: screenShareStatsResult,
        totalBytesReceived: prev.totalBytesReceived + bytesReceivedDelta,
        totalBytesSent: prev.totalBytesSent + bytesSentDelta,
        currentBitrateSent,
        currentBitrateReceived
      }));

      previousStatsRef.current = {
        producer: producerStats,
        consumer: consumerStats
      };
    } catch (error) {
      if (poll.isCurrent()) {
        voiceLogger.error('stats: collection failed', error);
      }
    } finally {
      poll.finish();
    }
  }, [parseTransportStats, parseScreenShareStats]);

  const applyPolling = useCallback(() => {
    const hasTransport =
      !!producerTransportRef.current || !!consumerTransportRef.current;
    const shouldPoll = hasTransport && subscriberCountRef.current > 0;

    if (shouldPoll === !!intervalRef.current) return;

    if (!shouldPoll) {
      pollGateRef.current.invalidate();
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }

      return;
    }

    collectStats();
    intervalRef.current = setInterval(collectStats, intervalMsRef.current);
  }, [collectStats]);

  // polling only runs while something is displaying the numbers: getStats on
  // three transports every second is real battery on a laptop
  const subscribe = useCallback(() => {
    subscriberCountRef.current += 1;
    applyPolling();

    return () => {
      subscriberCountRef.current = Math.max(0, subscriberCountRef.current - 1);
      applyPolling();
    };
  }, [applyPolling]);

  const startMonitoring = useCallback(
    (
      producerTransport?: Transport | null,
      consumerTransport?: Transport | null,
      intervalMs: number = 1000
    ) => {
      pollGateRef.current.invalidate();
      if (producerTransportRef.current !== (producerTransport || null))
        previousStatsRef.current.producer = null;
      if (consumerTransportRef.current !== (consumerTransport || null)) {
        previousStatsRef.current.consumer = null;
        receiveLossRef.current = createReceiveLossCounter();
      }
      producerTransportRef.current = producerTransport || null;
      consumerTransportRef.current = consumerTransport || null;
      intervalMsRef.current = intervalMs;

      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }

      applyPolling();
    },
    [applyPolling]
  );

  const setScreenShareProducer = useCallback(
    (producer: Producer<AppData> | null | undefined) => {
      if (screenShareProducerRef.current !== (producer || null)) {
        pollGateRef.current.invalidate();
        previousDiagnosticRef.current = null;
        previousScreenShareStatsRef.current = null;
      }
      screenShareProducerRef.current = producer || null;

      if (!producer) {
        previousScreenShareStatsRef.current = null;

        setStats((prev) => ({
          ...prev,
          screenShare: null
        }));
      }
    },
    []
  );

  const stopMonitoring = useCallback(() => {
    pollGateRef.current.invalidate();
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    producerTransportRef.current = null;
    consumerTransportRef.current = null;
    screenShareProducerRef.current = null;
    previousDiagnosticRef.current = null;

    voiceLogger.info('stats: monitoring stopped', {
      reason: 'session teardown'
    });
  }, []);

  const resetStats = useCallback(() => {
    pollGateRef.current.invalidate();
    setStats({
      producer: null,
      consumer: null,
      screenShare: null,
      totalBytesReceived: 0,
      totalBytesSent: 0,
      currentBitrateSent: 0,
      currentBitrateReceived: 0
    });

    previousStatsRef.current = {
      producer: null,
      consumer: null
    };

    previousScreenShareStatsRef.current = null;
    receiveLossRef.current = createReceiveLossCounter();

    voiceLogger.info('stats: reset');
  }, []);

  const printStats = useCallback(() => {
    voiceLogger.info('stats: current', { stats });
  }, [stats]);

  useEffect(() => {
    window.sharkordDebug = {
      ...window.sharkordDebug,
      printVoiceStats: printStats
    };

    return () => {
      delete window.sharkordDebug?.printVoiceStats;
    };
  }, [printStats]);

  useEffect(() => {
    const pollGate = pollGateRef.current;

    return () => {
      pollGate.invalidate();
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, []);

  return {
    stats,
    startMonitoring,
    stopMonitoring,
    subscribe,
    resetStats,
    setScreenShareProducer
  };
};

export { useTransportStats };
