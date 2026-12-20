import type { Consumer, Producer, WebRtcTransport } from 'mediasoup/types';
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
  type TStream = { stream: Producer | Consumer; direction: 'send' | 'recv' };
  const streams = new Map<string, TStream>();
  const baselines = new WeakMap<TStream, Map<number, TCounters>>();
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
      const batch = [...streams.values()].slice(0, 8);
      for (const entry of batch) {
        const { stream, direction } = entry;
        if (transport.closed) return;
        if (stream.closed || streams.get(stream.id) !== entry) continue;
        streams.delete(stream.id);
        streams.set(stream.id, entry);
        let stats;
        try {
          stats = await stream.getStats();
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
          if (!before) continue;
          const delta = getMediaDropDelta(stat, before);
          const size = Math.max(
            delta.packetsLost,
            delta.packetsDiscarded,
            delta.nackPackets
          );
          if (size <= largestDrop) continue;
          largestDrop = size;
          const id =
            direction === 'recv'
              ? { producerId: stream.id }
              : { consumerId: stream.id };
          incident = {
            ...id,
            ...delta,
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
      const [stats] = await transport.getStats().catch(() => []);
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

  const watch = (
    stream: Producer | Consumer,
    direction: TStream['direction']
  ) => {
    streams.set(stream.id, { stream, direction });
    schedule();
    return () => {
      streams.delete(stream.id);
      if (streams.size) return;
      clearTimeout(timer);
      timer = undefined;
    };
  };

  transport.observer.on('newproducer', (producer) => {
    producer.observer.once('close', watch(producer, 'recv'));
  });
  transport.observer.on('newconsumer', (consumer) => {
    consumer.observer.once('close', watch(consumer, 'send'));
  });
  transport.observer.once('close', () => {
    clearTimeout(timer);
    streams.clear();
  });
};

export { getMediaDropDelta, monitorMediaTransport };
