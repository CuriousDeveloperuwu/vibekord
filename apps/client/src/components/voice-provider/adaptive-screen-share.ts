import {
  createScreenUploadBudget,
  readScreenUploadSample
} from './screen-upload-budget';

// CPU safety valve and queue-delay guard above Chromium's congestion controller.
// Never infer bandwidth pressure from a static screen. Keep the configured
// ceiling, negotiated codec, SVC/simulcast layout and receiver layer preference.
const POLL_MS = 3000;
const DOWN_SAMPLES = 3;
const UP_SAMPLES = 8;
const DOWN_COOLDOWN_MS = 15_000;
const UP_COOLDOWN_MS = 45_000;
const RECOVERY_BACKOFF_MS = 90_000;
const MAX_STEP = 2;

type TSample = {
  id: string;
  at: number;
  frames: number;
  reason: string;
};

export const readAdaptiveSample = (
  report: RTCStatsReport
): TSample | undefined => {
  const samples: TSample[] = [];
  for (const raw of report.values()) {
    const stat = raw as Record<string, unknown>;
    if (
      stat.type !== 'outbound-rtp' ||
      (stat.kind ?? stat.mediaType) !== 'video'
    )
      continue;
    const codec =
      typeof stat.codecId === 'string' ? report.get(stat.codecId) : undefined;
    if (
      typeof codec?.mimeType === 'string' &&
      /\/(rtx|red|ulpfec|flexfec-03)$/i.test(codec.mimeType)
    )
      continue;
    if (
      typeof stat.id !== 'string' ||
      typeof stat.timestamp !== 'number' ||
      !Number.isFinite(stat.timestamp) ||
      typeof stat.framesEncoded !== 'number' ||
      !Number.isFinite(stat.framesEncoded) ||
      stat.framesEncoded < 0
    )
      continue;
    samples.push({
      id: stat.id,
      at: stat.timestamp,
      frames: stat.framesEncoded,
      reason:
        typeof stat.qualityLimitationReason === 'string'
          ? stat.qualityLimitationReason
          : 'unknown'
    });
  }
  // More than one media stream is not a single-encoding observation.
  return samples.length === 1 ? samples[0] : undefined;
};

export const createAdaptivePolicy = () => {
  let step = 0;
  let previous: TSample | undefined;
  let cpu = 0;
  let healthy = 0;
  let lastChange = -Infinity;
  let lastRecovery = -Infinity;
  let recoveryNotBefore = -Infinity;
  const resetEvidence = () => {
    previous = undefined;
    cpu = 0;
    healthy = 0;
  };
  const observe = (sample?: TSample): number | undefined => {
    if (!sample) {
      resetEvidence();
      return;
    }
    const prev = previous;
    // Cached getStats snapshots are not independent evidence.
    if (prev && prev.id === sample.id && prev.at === sample.at) return;
    previous = sample;
    if (
      !prev ||
      prev.id !== sample.id ||
      sample.at <= prev.at ||
      sample.at - prev.at > POLL_MS * 3 ||
      sample.frames <= prev.frames
    ) {
      cpu = 0;
      healthy = 0;
      return;
    }
    cpu = sample.reason === 'cpu' ? cpu + 1 : 0;
    healthy = sample.reason === 'none' ? healthy + 1 : 0;
    if (
      step < MAX_STEP &&
      cpu >= DOWN_SAMPLES &&
      sample.at - lastChange >= DOWN_COOLDOWN_MS
    )
      return step + 1;
    if (
      step > 0 &&
      healthy >= UP_SAMPLES &&
      sample.at - lastChange >= UP_COOLDOWN_MS &&
      sample.at >= recoveryNotBefore
    )
      return step - 1;
  };
  const commit = (next: number, at: number) => {
    if (next < step) lastRecovery = at;
    if (next > step && at - lastRecovery < RECOVERY_BACKOFF_MS)
      recoveryNotBefore = at + RECOVERY_BACKOFF_MS;
    step = next;
    lastChange = at;
    resetEvidence();
  };
  return {
    observe,
    commit,
    resetEvidence,
    get step() {
      return step;
    }
  };
};

// The original user-selected sender cap remains the ceiling. For detail/text,
// preserve resolution; for motion, preserve the frame-rate cap.
export const adaptiveCap = (motion: boolean, original: number, step: number) =>
  step === 0
    ? original
    : motion
      ? original * [1, 1.25, 1.5][step]!
      : Math.min(
          original,
          Math.max(
            Math.min(10, original),
            Math.floor(original * [1, 0.75, 0.5][step]!)
          )
        );

type TOptions = {
  sender: RTCRtpSender | undefined;
  contentHint: string;
  isCurrent: () => boolean;
  onChange: (step: number, cap: number) => void;
  onError: (error: unknown) => void;
  onBudgetChange?: (bps: number) => void;
};

// One non-overlapping timer per live screen producer. Stop is idempotent and
// invalidates pending reads. A setParameters already submitted cannot be cancelled.
export const startAdaptiveScreenShare = ({
  sender,
  contentHint,
  isCurrent,
  onChange,
  onError,
  onBudgetChange
}: TOptions) => {
  if (!sender || typeof sender.getStats !== 'function') return () => {};
  const motion = contentHint === 'motion';
  const policy = createAdaptivePolicy();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let track: MediaStreamTrack | null = null;
  let original: number | undefined;
  let applied: number | undefined;
  let budget: ReturnType<typeof createScreenUploadBudget> | undefined;
  let budgetRelinquished = false;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
  };
  const current = () => !stopped && isCurrent();
  const schedule = () => {
    if (current()) timer = setTimeout(poll, POLL_MS);
  };
  const poll = async () => {
    if (!current()) return;
    try {
      const active = sender.track;
      if (active !== track) {
        track = active;
        policy.resetEvidence();
      }
      if (
        !active ||
        active.readyState !== 'live' ||
        !active.enabled ||
        active.muted
      ) {
        policy.resetEvidence();
        return;
      }
      const stats = await sender.getStats();
      const sample = readAdaptiveSample(stats);
      if (
        !current() ||
        sender.track !== active ||
        active.readyState !== 'live' ||
        !active.enabled ||
        active.muted
      ) {
        policy.resetEvidence();
        return;
      }
      const parameters = sender.getParameters();
      const encoding = parameters.encodings[0];
      // Do not change layered streams or an inactive encoding. This also keeps
      // the policy out of any future SVC configuration it does not understand.
      const mode = (
        encoding as
          (RTCRtpEncodingParameters & { scalabilityMode?: string }) | undefined
      )?.scalabilityMode;
      if (
        parameters.encodings.length !== 1 ||
        !encoding ||
        encoding.active === false ||
        (mode && mode !== 'L1T1')
      ) {
        stop();
        return;
      }
      const cap = motion
        ? (encoding.scaleResolutionDownBy ?? 1)
        : encoding.maxFramerate;
      if (
        typeof cap !== 'number' ||
        !Number.isFinite(cap) ||
        cap <= 0 ||
        (motion && cap < 1)
      ) {
        stop();
        return;
      }
      if (original === undefined) {
        original = cap;
        applied = cap;
      }
      // A different writer changed this setting; relinquish ownership.
      if (cap !== applied) {
        stop();
        return;
      }
      // Share the existing sender writer so CPU adaptation cannot race a
      // bitrate transaction. The user's original maximum remains the ceiling.
      if (
        !budgetRelinquished &&
        typeof encoding.maxBitrate === 'number' &&
        Number.isFinite(encoding.maxBitrate) &&
        encoding.maxBitrate > 0
      ) {
        budget ??= createScreenUploadBudget(encoding.maxBitrate);
        if (budget.cap !== encoding.maxBitrate) {
          budgetRelinquished = true;
        } else {
          const bitrate = budget.observe(readScreenUploadSample(stats));
          if (bitrate !== undefined) {
            if (!current() || sender.track !== active) return;
            encoding.maxBitrate = bitrate;
            await sender.setParameters(parameters);
            if (current()) onBudgetChange?.(bitrate);
            return;
          }
        }
      }
      const next = policy.observe(sample);
      if (next === undefined || !sample) return;
      const desired = adaptiveCap(motion, original, next);
      if (desired === cap) {
        policy.commit(next, sample.at);
        return;
      }
      if (motion && desired > cap) {
        const { width, height } = active.getSettings();
        // Never intentionally shrink an already tiny source, or guess its size.
        if (
          !width ||
          !height ||
          width / desired < 320 ||
          height / desired < 180
        ) {
          policy.resetEvidence();
          return;
        }
      }
      if (!current() || sender.track !== active) return;
      if (motion) encoding.scaleResolutionDownBy = desired;
      else encoding.maxFramerate = desired;
      // Use the fresh parameters transaction; only change the chosen field.
      await sender.setParameters(parameters);
      if (!current()) return;
      applied = desired;
      policy.commit(next, sample.at);
      onChange(next, desired);
    } catch (error) {
      // Browser rejected a change or stats were inaccessible: leave the last
      // accepted configuration alone and let WebRTC handle adaptation.
      const reportError = current();
      stop();
      if (reportError) onError(error);
    } finally {
      schedule();
    }
  };
  schedule();
  return stop;
};
