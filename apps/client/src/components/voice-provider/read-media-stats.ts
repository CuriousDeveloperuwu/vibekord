import { createMediaStatsReader } from '@sharkord/shared';

export const readMediaStats = createMediaStatsReader(
  (media: { getStats: () => Promise<RTCStatsReport> }) => media.getStats()
);
