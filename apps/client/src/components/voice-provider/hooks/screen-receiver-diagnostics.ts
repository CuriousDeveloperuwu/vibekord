import type { Consumer } from 'mediasoup-client/types';
import { readMediaStats } from '../read-media-stats';

const counters = [
  'bytesReceived',
  'packetsReceived',
  'packetsLost',
  'framesReceived',
  'framesDecoded',
  'framesDropped',
  'framesPerSecond',
  'keyFramesDecoded',
  'freezeCount',
  'totalFreezesDuration',
  'jitter',
  'jitterBufferDelay',
  'jitterBufferEmittedCount',
  'frameWidth',
  'frameHeight',
  'nackCount',
  'pliCount'
] as const;

const logScreenReceiverStats = (consumer: Consumer, remoteId: number) => {
  let stopped = false;
  let previous: { at: number; frames: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const collect = async () => {
    if (stopped || consumer.closed) return;
    try {
      const report = await readMediaStats(consumer);
      if (stopped || consumer.closed) return;
      for (const stat of report.values()) {
        if (stat.type !== 'inbound-rtp') continue;
        const values: Record<string, number> = {};
        for (const key of counters) {
          const value: unknown = stat[key];
          if (typeof value === 'number' && Number.isFinite(value)) {
            values[key] = value;
          }
        }
        const at = stat.timestamp;
        const frames = values.framesDecoded;
        const decodedFps =
          previous && at > previous.at && frames >= previous.frames
            ? Math.round(
                ((frames - previous.frames) * 1000) / (at - previous.at)
              )
            : undefined;
        if (Number.isFinite(at) && frames !== undefined)
          previous = { at, frames };
        console.info(
          '[capture-diagnostics] ' +
            JSON.stringify({
              event: 'screen receiver',
              remoteId,
              paused: consumer.paused,
              muted: consumer.track.muted,
              decodedFps,
              ...values
            })
        );
        break;
      }
    } catch {
      if (!stopped && !consumer.closed)
        console.info('[capture-diagnostics] screen receiver stats failed');
    } finally {
      if (!stopped && !consumer.closed) timer = setTimeout(collect, 5000);
    }
  };

  consumer.observer.once('close', () => {
    stopped = true;
    clearTimeout(timer);
  });
  timer = setTimeout(collect, 1000);
};

export { logScreenReceiverStats };
