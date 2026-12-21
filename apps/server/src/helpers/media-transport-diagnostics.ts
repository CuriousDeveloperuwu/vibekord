import type { Consumer, Producer, WebRtcTransport } from 'mediasoup/types';
import {
  readConsumerStats,
  readProducerStats,
  readWebRtcTransportStats
} from '../utils/read-media-stats';
import { recordServerDiagnostic } from './diagnostics';

type TCounters = {
  packetsLost: number;
  packetsDiscarded: number;
  nackPacketCount: number;
};

const getMediaDropDelta = (current: TCounters, previous: TCounters) => ({
  // late packets can lower the loss counter between receiver reports.
  packetsLost: Math.max(0, current.packetsLost - previous.packetsLost),
  packetsDiscarded: Math.max(
    0,
    current.packetsDiscarded - previous.packetsDiscarded
  ),
  nackPackets: Math.max(0, current.nackPacketCount - previous.nackPacketCount)
});

const monitorMediaTransport = (transport: WebRtcTransport) => {
  type TStream =
    | { stream: Producer; direction: 'recv' }
    | { stream: Consumer; direction: 'send' };
  const streams = new Map<string, TStream>();
  const baselines = new WeakMap<
    TStream,
    Map<number, TCounters & { timestamp: number }>
  >();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sampling = false;
  let lastWarning = -Infinity;

  const schedule = () => {
    if (timer || sampling || transport.closed || !streams.size) return;
    timer = setTimeout(sample, 2500);
    timer.unref();
  };

  const sample = async () => {
    timer = undefined;
    sampling = true;
    try {
      if (transport.dtlsState !== 'connected') return;
      let incident: Record<string, unknown> | undefined;
      let largestDrop = 0;
      // process a bounded batch and rotate it to cover large rooms over time.
      const batch: TStream[] = [];
      for (const entry of streams.values()) {
        batch.push(entry);
        if (batch.length === 8) break;
      }
      for (const entry of batch) {
        const { stream, direction } = entry;
        if (transport.closed) return;
        if (stream.closed || streams.get(stream.id) !== entry) continue;
        streams.delete(stream.id);
        streams.set(stream.id, entry);
        let stats;
        try {
          stats = await (entry.direction === 'recv'
            ? readProducerStats(entry.stream)
            : readConsumerStats(entry.stream));
        } catch {
          continue;
        }
        if (stream.closed || transport.closed) continue;
        const previous = baselines.get(entry);
        const type = direction === 'recv' ? 'inbound-rtp' : 'outbound-rtp';
        const mediaStats = stats.filter((stat) => stat.type === type);
        baselines.set(
          entry,
          new Map(mediaStats.map((stat) => [stat.ssrc, stat]))
        );
        for (const stat of mediaStats) {
          const before = previous?.get(stat.ssrc);
          if (!before || stat.timestamp <= before.timestamp) continue;
          const elapsedMs = stat.timestamp - before.timestamp;
          const delta = getMediaDropDelta(stat, before);
          const size =
            Math.max(
              delta.packetsLost,
              delta.packetsDiscarded,
              delta.nackPackets
            ) / elapsedMs;
          if (size <= largestDrop) continue;
          largestDrop = size;
          const id =
            direction === 'recv'
              ? { producerId: stream.id }
              : { consumerId: stream.id };
          incident = {
            ...id,
            ...delta,
            elapsedMs,
            direction,
            media: stat.kind,
            bitrateKbps: Math.round(stat.bitrate / 1000)
          };
        }
      }
      const now = performance.now();
      if (!incident || transport.closed || now - lastWarning < 5000) return;
      lastWarning = now;
      // fetch transport context only when there is a drop to report.
      const [stats] = await readWebRtcTransportStats(transport).catch(() => []);
      if (transport.closed) return;
      recordServerDiagnostic('warn', 'media packet drops', {
        ...incident,
        transportId: transport.id,
        sentKbps: stats ? Math.round(stats.sendBitrate / 1000) : undefined,
        availableKbps:
          stats?.availableOutgoingBitrate === undefined
            ? undefined
            : Math.round(stats.availableOutgoingBitrate / 1000)
      });
    } finally {
      sampling = false;
      schedule();
    }
  };

  const watch = (entry: TStream) => {
    const { stream } = entry;
    streams.set(stream.id, entry);
    schedule();
    return () => {
      streams.delete(stream.id);
      if (streams.size) return;
      clearTimeout(timer);
      timer = undefined;
    };
  };

  transport.observer.on('newproducer', (producer) => {
    producer.observer.once(
      'close',
      watch({ stream: producer, direction: 'recv' })
    );
  });
  transport.observer.on('newconsumer', (consumer) => {
    consumer.observer.once(
      'close',
      watch({ stream: consumer, direction: 'send' })
    );
  });
  transport.observer.once('close', () => {
    clearTimeout(timer);
    streams.clear();
  });
};

export { getMediaDropDelta, monitorMediaTransport };
