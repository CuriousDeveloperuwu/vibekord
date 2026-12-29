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

// Wi-Fi and long routes lose single packets without being congested, and at a low
// bitrate one of them is already a noticeable share of a second. Judge the loss over
// several seconds, otherwise the stream sinks to the minimum and never leaves it.
const LOSS_WINDOW = 5;
const LOSS_RATIO = 0.02;
const RAMP_LOSS_RATIO = 0.015;
const SEVERE_LOSS_RATIO = 0.04;
const MIN_LOST_PACKETS = 8;
// A delay that stays after this many reductions is not caused by this stream.
const MAX_FUTILE_REDUCTIONS = 3;
// Going straight back to the rate that filled the uplink causes the next ping spike.
const LIMIT_RATIO = 0.85;
const LIMIT_HOLD_MS = 60_000;
const MAX_LIMIT_HOLD_MS = 5 * 60_000;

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
  let losses: { packets: number; nacked: number }[] = [];
  let futileReductions = 0;
  let reducedAtProbeMs: number | undefined;
  let limit = ceiling;
  let limitUntil = 0;
  let limitHoldMs = LIMIT_HOLD_MS;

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
        good = delayPressure = futileReductions = 0;
        probes = [];
        losses = [];
        reducedAtProbeMs = undefined;
      }
      lastSample = sample.at;

      let severeDelay = false;
      if (sample.probeMs !== undefined) {
        let baseline = probes.length >= 3 ? Math.min(...probes) : undefined;
        if (
          sample.idleProbeMs !== undefined &&
          futileReductions < MAX_FUTILE_REDUCTIONS
        )
          baseline = Math.min(baseline ?? Infinity, sample.idleProbeMs);
        // Respond to queue growth before RTP loss. HTTPS probe duration is a
        // coarse shared-uplink signal, not a pure network RTT measurement.
        const increase = baseline === undefined ? 0 : sample.probeMs - baseline;
        const elevated =
          baseline !== undefined && increase >= Math.max(18, baseline * 0.25);
        severeDelay =
          baseline !== undefined && increase >= Math.max(70, baseline * 0.6);
        delayPressure = elevated ? delayPressure + 1 : 0;
        if (!elevated) futileReductions = 0;
        probes.push(sample.probeMs);
        if (probes.length > 60) probes.shift();
      } else delayPressure = 0;

      if (!canChange) {
        good = 0;
        return;
      }

      const nacked = sample.packets * sample.nackRatio;
      losses.push({ packets: sample.packets, nacked });
      if (losses.length > LOSS_WINDOW) losses.shift();
      const recentPackets = losses.reduce(
        (sum, { packets }) => sum + packets,
        0
      );
      const recentNacked = losses.reduce((sum, { nacked }) => sum + nacked, 0);
      const lossRatio = recentPackets > 0 ? recentNacked / recentPackets : 0;
      const severe =
        sample.packets >= 30 &&
        nacked >= MIN_LOST_PACKETS &&
        sample.nackRatio >= SEVERE_LOSS_RATIO;
      const loss =
        severe ||
        (recentPackets >= 30 &&
          recentNacked >= MIN_LOST_PACKETS &&
          lossRatio >= LOSS_RATIO);
      let next = bitrate;
      if (
        (loss || severeDelay || delayPressure >= 2) &&
        sample.at - lastChange >= 1000
      ) {
        reason = loss ? 'loss' : 'delay';
        // A known limit is only too high when reaching it causes pressure right away.
        // Later or below it the reason is noise or another device, and within seconds
        // of a reduction it is the old queue that still drains.
        const isAtLimit =
          sample.at >= limitUntil ||
          (bitrate >= limit && sample.at - lastChange <= 5000);

        if (isAtLimit && sample.at - lastReduction >= 5000) {
          limitHoldMs =
            limitUntil > 0 && sample.at - limitUntil < LIMIT_HOLD_MS
              ? Math.min(MAX_LIMIT_HOLD_MS, limitHoldMs * 2)
              : LIMIT_HOLD_MS;
          limit = Math.max(minimum, Math.floor(bitrate * LIMIT_RATIO));
          limitUntil = sample.at + limitHoldMs;
        }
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
        losses = [];
        if (!loss && sample.probeMs !== undefined) {
          const isFutile =
            reducedAtProbeMs !== undefined &&
            sample.probeMs >= reducedAtProbeMs * 0.9;
          futileReductions = isFutile ? futileReductions + 1 : 1;
          reducedAtProbeMs = sample.probeMs;
          // the route itself got slower, so this is the new normal
          if (futileReductions >= MAX_FUTILE_REDUCTIONS) {
            probes = [sample.probeMs, sample.probeMs, sample.probeMs];
            limitUntil = 0;
          }
        }
      } else if (
        sample.packets >= 30 &&
        lossRatio <= RAMP_LOSS_RATIO &&
        delayPressure === 0 &&
        !severeDelay &&
        sample.probeMs !== undefined &&
        sample.ingressKbps >= bitrate * 0.45 &&
        sample.at >= recoverAfter
      ) {
        good++;
        const target = sample.at < limitUntil ? limit : ceiling;
        if (bitrate < target && good >= 2 && sample.at - lastChange >= 2000) {
          reason = 'ramp';
          const step = repeatedPressure > 0 ? 0.12 : 0.3;
          next = Math.min(
            target,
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
