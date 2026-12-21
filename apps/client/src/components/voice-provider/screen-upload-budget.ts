type TSample = { id: string; at: number; rttMs: number; availableBps?: number };

export const readScreenUploadSample = (
  report: RTCStatsReport
): TSample | undefined => {
  const values = Array.from(report.values()) as Record<string, unknown>[];
  const transports = values.filter(
    (s) =>
      s.type === 'transport' && typeof s.selectedCandidatePairId === 'string'
  );
  const ids = new Set(transports.map((s) => s.selectedCandidatePairId));
  const pairs = values.filter(
    (s) =>
      s.type === 'candidate-pair' &&
      (ids.size
        ? ids.has(s.id)
        : s.nominated === true && s.state === 'succeeded')
  );
  if (pairs.length !== 1) return;
  const pair = pairs[0]!;
  if (
    typeof pair.id !== 'string' ||
    typeof pair.timestamp !== 'number' ||
    !Number.isFinite(pair.timestamp) ||
    typeof pair.currentRoundTripTime !== 'number' ||
    !Number.isFinite(pair.currentRoundTripTime) ||
    pair.currentRoundTripTime <= 0 ||
    pair.currentRoundTripTime > 10
  )
    return;
  const available = pair.availableOutgoingBitrate;
  return {
    id: pair.id,
    at: pair.timestamp,
    rttMs: pair.currentRoundTripTime * 1000,
    availableBps:
      typeof available === 'number' &&
      Number.isFinite(available) &&
      available > 0
        ? available
        : undefined
  };
};

// Do not compete with the browser's congestion controller during quiet or
// bandwidth-limited video alone. Only apply a lower cap on signs of growing
// queue delay, leaving room for voice and the browser's own probing.
export const createScreenUploadBudget = (ceiling: number) => {
  const floor = Math.min(ceiling, 500_000);
  let cap = ceiling;
  let previous: TSample | undefined;
  let history: number[] = [];
  let pressure = 0;
  let healthy = 0;
  const observe = (sample?: TSample): number | undefined => {
    if (!sample) {
      pressure = healthy = 0;
      return;
    }
    if (previous?.id === sample.id && sample.at <= previous.at) return;
    if (
      !previous ||
      previous.id !== sample.id ||
      sample.at - previous.at > 10_000
    ) {
      history = [];
      pressure = healthy = 0;
    }
    previous = sample;
    const baseline = history.length >= 3 ? Math.min(...history) : undefined;
    history.push(sample.rttMs);
    if (history.length > 20) history.shift();
    if (baseline === undefined) return;
    const increase = sample.rttMs - baseline;
    const elevated = increase >= Math.max(20, baseline * 0.3);
    const severe = increase >= Math.max(80, baseline * 0.75);
    pressure = elevated ? pressure + 1 : 0;
    healthy = elevated ? 0 : healthy + 1;
    let next = cap;
    if (severe || pressure >= 2) {
      next = Math.floor(cap * (severe ? 0.55 : 0.8));
      if (sample.availableBps !== undefined)
        next = Math.min(next, Math.floor(sample.availableBps * 0.8 - 128_000));
      next = Math.max(floor, next);
      pressure = healthy = 0;
    } else if (healthy >= 2 && cap < ceiling) {
      next = Math.min(ceiling, cap + Math.max(250_000, Math.round(cap * 0.3)));
      healthy = 0;
    }
    if (next === cap) return;
    cap = next;
    return cap;
  };
  return {
    observe,
    get cap() {
      return cap;
    }
  };
};
