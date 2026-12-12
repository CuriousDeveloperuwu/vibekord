const GRACE_PERIOD_MS = 5000;

// A fresh receive stream gets its own deadline, never a user's previous one.
// Weak keys allow stopped/replaced streams to be garbage collected.
const deadlines = new WeakMap<MediaStream, number>();

export const markNewScreenShare = (
  stream: MediaStream,
  now = performance.now()
) => {
  if (!deadlines.has(stream)) deadlines.set(stream, now + GRACE_PERIOD_MS);
};

export const getScreenShareGraceSeconds = (
  stream: MediaStream | undefined,
  now = performance.now()
): number => {
  if (!stream) return 0;

  const deadline = deadlines.get(stream);
  if (deadline === undefined) return 0;

  return Math.max(0, Math.min(5, Math.ceil((deadline - now) / 1000)));
};
