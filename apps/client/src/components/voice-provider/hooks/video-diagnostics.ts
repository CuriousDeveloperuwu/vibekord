import { recordBrowserDiagnostic } from '@/helpers/browser-diagnostics';
import type { Consumer, Producer } from 'mediasoup-client/types';
import { readMediaStats } from '../read-media-stats';

const SAMPLE_MS = 10000;
const fields = [
  'bytesSent',
  'bytesReceived',
  'packetsReceived',
  'packetsLost',
  'framesEncoded',
  'framesDecoded',
  'framesReceived',
  'framesDropped',
  'framesSent',
  'framesPerSecond',
  'frameWidth',
  'frameHeight',
  'freezeCount',
  'totalFreezesDuration',
  'jitter'
] as const;

// independent of the visible stats overlay, but only for active video.
// no overlapping getStats calls, no raw RTC report or source/remote user IDs.
export const monitorVideoDiagnostics = (
  media: Producer | Consumer,
  direction: 'sender' | 'receiver'
) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let previousTrack = media.track;
  const previous = new Map<string, { at: number; bytes: number }>();
  const sender = direction === 'sender';
  const identity = sender
    ? { producerId: media.id }
    : {
        consumerId: media.id,
        producerId: 'producerId' in media ? media.producerId : undefined
      };
  const collect = async () => {
    if (stopped || media.closed) return;
    try {
      if (media.paused) {
        previous.clear();
        return;
      }
      const track = media.track;
      if (track !== previousTrack) {
        previous.clear();
        previousTrack = track;
      }
      const report = await readMediaStats(media);
      if (stopped || media.closed || media.paused || media.track !== track)
        return;

      let layer = 0;
      const next = new Map<string, { at: number; bytes: number }>();
      for (const stat of report.values()) {
        if (
          stat.type !== (sender ? 'outbound-rtp' : 'inbound-rtp') ||
          (stat.kind ?? stat.mediaType) !== 'video'
        )
          continue;
        const codec =
          typeof stat.codecId === 'string'
            ? report.get(stat.codecId)
            : undefined;
        if (
          typeof codec?.mimeType === 'string' &&
          /\/(rtx|red|ulpfec|flexfec-03)$/i.test(codec.mimeType)
        )
          continue;
        const data: Record<string, unknown> = {
          ...identity,
          direction,
          layer,
          codec: codec?.mimeType,
          limitation: stat.qualityLimitationReason,
          powerEfficient: sender
            ? stat.powerEfficientEncoder
            : stat.powerEfficientDecoder
        };
        for (const key of fields) data[key] = stat[key];
        const bytes: unknown = sender ? stat.bytesSent : stat.bytesReceived;
        const at: unknown = stat.timestamp;
        const id: unknown = stat.id;
        if (
          typeof id === 'string' &&
          typeof bytes === 'number' &&
          Number.isFinite(bytes) &&
          typeof at === 'number' &&
          Number.isFinite(at)
        ) {
          const prior = previous.get(id);
          if (
            prior &&
            at > prior.at &&
            at - prior.at <= 30000 &&
            bytes >= prior.bytes
          )
            data.bitrateKbps = Math.round(
              ((bytes - prior.bytes) * 8) / (at - prior.at)
            );
          next.set(id, { at, bytes });
        }
        recordBrowserDiagnostic(
          'info',
          sender ? 'screen sender sample' : 'screen receiver sample',
          data
        );
        if (++layer === 3) break;
      }
      previous.clear();
      for (const [id, sample] of next) previous.set(id, sample);
    } catch {
      if (!stopped && !media.closed)
        recordBrowserDiagnostic(
          'warn',
          sender
            ? 'screen sender stats failed'
            : 'screen receiver stats failed',
          identity
        );
      previous.clear();
    } finally {
      if (!stopped && !media.closed) timer = setTimeout(collect, SAMPLE_MS);
    }
  };
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    previous.clear();
  };
  if ('producerId' in media) media.observer.once('close', stop);
  else media.observer.once('close', stop);
  timer = setTimeout(collect, SAMPLE_MS);
};
