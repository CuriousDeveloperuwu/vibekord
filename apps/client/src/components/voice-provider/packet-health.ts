// Interval statistics, not lifetime counters. Keep SSRC/stat-ID baselines
// separate so a source switch cannot masquerade as packet loss.
type TStat = Record<string, unknown> & { id: string; type: string };
type TDirection = 'send' | 'recv';
type TMedia = 'audio' | 'video';
const number = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const delta = (a: TStat, b: TStat, k: string) => {
  const x = number(a[k]),
    y = number(b[k]);
  return x !== undefined && y !== undefined && x >= y ? x - y : undefined;
};
export const createReceiveLossCounter = () => {
  let previous = new Map<string, TStat>();
  let lastAt = 0;
  return (stats: Iterable<TStat>, at: number) => {
    const current = new Map<string, TStat>();
    let lost = 0;
    for (const stat of stats) {
      if (stat.type !== 'inbound-rtp') continue;
      current.set(stat.id, stat);
      const old = previous.get(stat.id);
      if (!old || at <= lastAt || at - lastAt > 15000) continue;
      if (delta(stat, old, 'packetsReceived') === undefined) continue;
      lost += delta(stat, old, 'packetsLost') ?? 0;
    }
    previous = current;
    lastAt = at;
    return lost;
  };
};
export const selectedCandidate = (stats: TStat[]) => {
  const id = stats.find(
    (s) =>
      s.type === 'transport' && typeof s.selectedCandidatePairId === 'string'
  )?.selectedCandidatePairId;
  return stats.find(
    (s) =>
      s.type === 'candidate-pair' &&
      (id ? s.id === id : s.nominated === true && s.state === 'succeeded')
  );
};
export const createPacketHealth = (direction: TDirection) => {
  let previous = new Map<string, TStat>();
  let lastAt = 0;
  let lastLog = 0;
  return {
    observe(report: Iterable<TStat>, at: number) {
      const stats = [...report];
      const elapsed = (at - lastAt) / 1000;
      const before = previous;
      previous = new Map(stats.map((s) => [s.id, s]));
      lastAt = at;
      if (elapsed <= 0 || elapsed > 15 || before.size === 0) return [];
      const pair = selectedCandidate(stats);
      const rtt = number(pair?.currentRoundTripTime);
      const available = number(pair?.availableOutgoingBitrate);
      const result = [];
      for (const media of ['audio', 'video'] as TMedia[]) {
        let packets = 0,
          lost = 0,
          bytes = 0,
          retransmits = 0,
          conceal = 0,
          samples = 0,
          jitter = 0,
          bufferDelay = 0,
          emitted = 0;
        let hasLoss = false,
          matched = false;
        let remoteLoss: number | undefined;
        for (const s of stats) {
          const old = before.get(s.id);
          if (!old || (s.kind !== media && s.mediaType !== media)) continue;
          if (direction === 'send' && s.type === 'remote-inbound-rtp') {
            const fraction = number(s.fractionLost);
            // Remote reports arrive asynchronously; don't turn missing reports into 0% loss.
            if (fraction !== undefined && fraction >= 0 && fraction <= 1)
              remoteLoss = Math.max(remoteLoss ?? 0, fraction);
            lost += delta(s, old, 'packetsLost') ?? 0;
            jitter = Math.max(jitter, (number(s.jitter) ?? 0) * 1000);
            continue;
          }
          if (
            s.type !== (direction === 'send' ? 'outbound-rtp' : 'inbound-rtp')
          )
            continue;
          const n = delta(
            s,
            old,
            direction === 'send' ? 'packetsSent' : 'packetsReceived'
          );
          const b = delta(
            s,
            old,
            direction === 'send' ? 'bytesSent' : 'bytesReceived'
          );
          if (n === undefined || b === undefined) continue;
          matched = true;
          packets += n;
          bytes += b;
          retransmits += delta(s, old, 'retransmittedPacketsSent') ?? 0;
          if (direction === 'recv') {
            const l = delta(s, old, 'packetsLost');
            if (l !== undefined) {
              hasLoss = true;
              lost += l;
            }
            jitter = Math.max(jitter, (number(s.jitter) ?? 0) * 1000);
            conceal += delta(s, old, 'concealedSamples') ?? 0;
            samples += delta(s, old, 'totalSamplesReceived') ?? 0;
            bufferDelay += delta(s, old, 'jitterBufferDelay') ?? 0;
            emitted += delta(s, old, 'jitterBufferEmittedCount') ?? 0;
          }
        }
        if (!matched) continue;
        const lossRatio =
          direction === 'send'
            ? remoteLoss
            : hasLoss && packets + lost > 0
              ? lost / (packets + lost)
              : undefined;
        const concealmentRatio =
          samples > 0 ? Math.min(1, conceal / samples) : undefined;
        const degraded =
          (lossRatio ?? 0) >= 0.02 ||
          (rtt ?? 0) >= 0.2 ||
          (media === 'audio' &&
            (jitter >= 30 || (concealmentRatio ?? 0) >= 0.02));
        result.push({
          degraded,
          data: {
            direction,
            media,
            packetsSent: direction === 'send' ? packets : undefined,
            packetsReceived: direction === 'recv' ? packets : undefined,
            packetsLost:
              (direction === 'send' && remoteLoss === undefined) ||
              (direction === 'recv' && !hasLoss)
                ? undefined
                : lost,
            bitrateKbps: (bytes * 8) / elapsed / 1000,
            lossRatio,
            retransmittedPacketsSent:
              direction === 'send' ? retransmits : undefined,
            jitterMs: jitter,
            rttMs: rtt === undefined ? undefined : rtt * 1000,
            jitterBufferMs:
              emitted > 0 ? (bufferDelay / emitted) * 1000 : undefined,
            concealmentRatio,
            availableKbps:
              available === undefined ? undefined : available / 1000
          }
        });
      }
      if (
        !result.length ||
        at - lastLog < (result.some((s) => s.degraded) ? 5000 : 15000)
      )
        return [];
      lastLog = at;
      return result;
    }
  };
};
