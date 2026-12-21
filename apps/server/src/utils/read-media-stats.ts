import { createMediaStatsReader } from '@sharkord/shared';
import type { Consumer, Producer, WebRtcTransport } from 'mediasoup/types';

const readProducerStats = createMediaStatsReader((producer: Producer) =>
  producer.getStats()
);
const readConsumerStats = createMediaStatsReader((consumer: Consumer) =>
  consumer.getStats()
);
const readWebRtcTransportStats = createMediaStatsReader(
  (transport: WebRtcTransport) => transport.getStats()
);

export { readConsumerStats, readProducerStats, readWebRtcTransportStats };
