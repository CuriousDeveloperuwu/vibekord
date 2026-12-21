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

// Start below the configured ceiling to leave headroom on a shared uplink.
// The ceiling is still the target; healthy, fresh feedback quickly ramps up.
const nativeStartingBitrate = (maximum: number) => {
  const ceiling = nativeBitrateCeiling(maximum);
  return Math.min(
    ceiling,
    Math.max(500, Math.min(6000, Math.round(ceiling * 0.65)))
  );
};

const createNativeBitratePolicy = (maximum: number) => {
  const ceiling = nativeBitrateCeiling(maximum);
  const minimum = Math.min(ceiling, 500);
  let bitrate = nativeStartingBitrate(maximum);
  let lastSample = 0;
  let delayPressure = 0;
  let good = 0;
  let recoverAfter = 0;
  let lastChange = 0;
  let probes: number[] = [];
  let reason: 'startup' | 'loss' | 'delay' | 'ramp' = 'startup';
  let lastReduction = -Infinity;
  let repeatedPressure = 0;

  const reconcile = (applied: number) => {
    bitrate = Math.max(minimum, Math.min(ceiling, applied));
    good = 0;
  };

  return {
    get bitrate() {
      return bitrate;
    },
    get reason() {
      return reason;
    },
    reconcile,
    observe(raw: unknown, canChange = true) {
      const sample = parseNativeFeedback(raw);
      if (!sample || sample.at <= lastSample) return;
      if (lastSample && sample.at - lastSample > 5000) {
        good = delayPressure = 0;
        probes = [];
      }
      lastSample = sample.at;

      let severeDelay = false;
      if (sample.probeMs !== undefined) {
        let baseline = probes.length >= 3 ? Math.min(...probes) : undefined;
        if (sample.idleProbeMs !== undefined)
          baseline = Math.min(baseline ?? Infinity, sample.idleProbeMs);
        // Respond to queue growth before RTP loss. HTTPS probe duration is a
        // coarse shared-uplink signal, not a pure network RTT measurement.
        const increase = baseline === undefined ? 0 : sample.probeMs - baseline;
        const elevated =
          baseline !== undefined && increase >= Math.max(18, baseline * 0.25);
        severeDelay =
          baseline !== undefined && increase >= Math.max(70, baseline * 0.6);
        delayPressure = elevated ? delayPressure + 1 : 0;
        probes.push(sample.probeMs);
        if (probes.length > 60) probes.shift();
      } else delayPressure = 0;

      if (!canChange) {
        good = 0;
        return;
      }

      const loss = sample.packets >= 30 && sample.nackRatio >= 0.008;
      const severe = sample.packets >= 30 && sample.nackRatio >= 0.04;
      let next = bitrate;
      if (
        (loss || severeDelay || delayPressure >= 2) &&
        sample.at - lastChange >= 1000
      ) {
        reason = loss ? 'loss' : 'delay';
        next = Math.max(
          minimum,
          Math.floor(bitrate * (severe || severeDelay ? 0.55 : 0.78))
        );
        repeatedPressure =
          sample.at - lastReduction < 10_000
            ? Math.min(3, repeatedPressure + 1)
            : 0;
        lastReduction = sample.at;
        recoverAfter = sample.at + 2000 + repeatedPressure * 1000;
        good = 0;
        delayPressure = 0;
      } else if (
        sample.packets >= 30 &&
        sample.nackRatio <= 0.002 &&
        delayPressure === 0 &&
        !severeDelay &&
        sample.probeMs !== undefined &&
        sample.ingressKbps >= bitrate * 0.45 &&
        sample.at >= recoverAfter
      ) {
        good++;
        if (bitrate < ceiling && good >= 2 && sample.at - lastChange >= 2000) {
          reason = 'ramp';
          const step = repeatedPressure > 0 ? 0.12 : 0.3;
          next = Math.min(
            ceiling,
            bitrate + Math.min(2500, Math.max(250, Math.round(bitrate * step)))
          );
          good = 0;
          if (sample.at - lastReduction >= 10_000) repeatedPressure = 0;
        }
      } else good = 0;
      if (next === bitrate) return;
      bitrate = next;
      lastChange = sample.at;
      return next;
    }
  };
};

export {
  createNativeBitratePolicy,
  nativeBitrateCeiling,
  nativeStartingBitrate,
  parseNativeFeedback
};
