type TFeedback = {
  v: 1;
  at: number;
  packets: number;
  nackRatio: number;
  ingressKbps: number;
  probeMs?: number;
  idleProbeMs?: number;
};

const finite = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max;

const parseNativeFeedback = (raw: unknown): TFeedback | undefined => {
  if (!raw || typeof raw !== 'object') return;
  const value = raw as Partial<TFeedback>;
  if (
    value.v !== 1 ||
    !Number.isSafeInteger(value.at) ||
    !finite(value.packets, 0, 10000000) ||
    !finite(value.nackRatio, 0, 1) ||
    !finite(value.ingressKbps, 0, 1000000)
  )
    return;
  return {
    v: 1,
    at: value.at!,
    packets: value.packets,
    nackRatio: value.nackRatio,
    ingressKbps: value.ingressKbps,
    probeMs: finite(value.probeMs, 0, 6000) ? value.probeMs : undefined,
    idleProbeMs: finite(value.idleProbeMs, 0, 1000)
      ? value.idleProbeMs
      : undefined
  };
};

// qsv takes a 16-bit bitrate; use the same safe limit for live updates.
const nativeBitrateCeiling = (maximum: number) => Math.min(65535, maximum);

const createNativeBitratePolicy = (maximum: number) => {
  const ceiling = nativeBitrateCeiling(maximum);
  const minimum = Math.min(ceiling, 500);
  let bitrate = ceiling;
  let lastSample = 0;
  let delayPressure = 0;
  let good = 0;
  let recoverAfter = 0;
  let lastChange = 0;
  let probes: number[] = [];
  let reason: 'startup' | 'loss' | 'delay' | 'ramp' = 'startup';
  return {
    get bitrate() {
      return bitrate;
    },
    get reason() {
      return reason;
    },
    observe(raw: unknown, canChange = true) {
      const sample = parseNativeFeedback(raw);
      if (!sample || sample.at <= lastSample) return;
      if (lastSample && sample.at - lastSample > 10000) {
        good = delayPressure = 0;
        probes = [];
      }
      lastSample = sample.at;
      if (sample.probeMs !== undefined) {
        let baseline = probes.length >= 3 ? Math.min(...probes) : undefined;
        if (sample.idleProbeMs !== undefined) {
          baseline = Math.min(baseline ?? Infinity, sample.idleProbeMs);
        }
        // HTTPS probe duration is a coarse shared-uplink signal, not RTP RTT.
        const elevated =
          baseline !== undefined &&
          sample.probeMs - baseline >= Math.max(35, baseline * 0.5);
        delayPressure = elevated ? delayPressure + 1 : 0;
        probes.push(sample.probeMs);
        if (probes.length > 60) probes.shift();
      } else delayPressure = 0;
      if (!canChange) {
        good = 0;
        return;
      }
      const loss = sample.packets >= 30 && sample.nackRatio >= 0.01;
      const severe = sample.packets >= 30 && sample.nackRatio >= 0.05;
      let next = bitrate;
      if ((loss || delayPressure >= 2) && sample.at - lastChange >= 1000) {
        reason = loss ? 'loss' : 'delay';
        next = Math.max(minimum, Math.floor(bitrate * (severe ? 0.5 : 0.7)));
        recoverAfter = sample.at + 15000;
        good = 0;
        delayPressure = 0;
      } else if (
        sample.packets >= 30 &&
        sample.nackRatio <= 0.002 &&
        delayPressure === 0 &&
        sample.ingressKbps >= bitrate * 0.6 &&
        sample.at >= recoverAfter
      ) {
        good++;
        if (bitrate < ceiling && good >= 5 && sample.at - lastChange >= 5000) {
          reason = 'ramp';
          next = Math.min(
            ceiling,
            bitrate + Math.min(500, Math.max(100, Math.round(bitrate * 0.1)))
          );
          good = 0;
        }
      } else good = 0;
      if (next === bitrate) return;
      bitrate = next;
      lastChange = sample.at;
      return next;
    }
  };
};

export { createNativeBitratePolicy, nativeBitrateCeiling, parseNativeFeedback };
