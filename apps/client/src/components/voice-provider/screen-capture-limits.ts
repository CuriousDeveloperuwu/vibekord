type TCaptureLimits = {
  width: number;
  height: number;
  frameRate: number;
};

type TCaptureTrack = Pick<
  MediaStreamTrack,
  'getSettings' | 'getConstraints' | 'applyConstraints'
>;

const readCaptureGeometry = (track: TCaptureTrack) => {
  const { width, height, frameRate } = track.getSettings();
  return { width, height, frameRate };
};

const exceedsLimits = (
  actual: ReturnType<typeof readCaptureGeometry>,
  limits: TCaptureLimits
) =>
  (actual.width !== undefined && actual.width > limits.width) ||
  (actual.height !== undefined && actual.height > limits.height) ||
  (actual.frameRate !== undefined && actual.frameRate > limits.frameRate);

// Keep the initial source chooser unchanged. Only request a tighter envelope
// on the consented track when the browser returned more than requested.
// Never insert a canvas, a second capture track or a manual frame converter.
const limitScreenCapture = async (
  track: TCaptureTrack,
  limits: TCaptureLimits
) => {
  const before = readCaptureGeometry(track);
  if (
    !Object.values(limits).every((value) => Number.isFinite(value) && value > 0)
  ) {
    return { status: 'invalid-limits', before, after: before } as const;
  }
  if (!exceedsLimits(before, limits)) {
    return { status: 'unchanged', before, after: before } as const;
  }

  try {
    const existing = track.getConstraints();
    await track.applyConstraints({
      ...existing,
      width: { ideal: limits.width, max: limits.width },
      height: { ideal: limits.height, max: limits.height },
      frameRate: { ideal: limits.frameRate, max: limits.frameRate }
    });
  } catch {
    // Some capture implementations cannot provide a requested envelope.
    // Keep the original track and let the existing encoder path handle it.
    return {
      status: 'rejected',
      before,
      after: readCaptureGeometry(track)
    } as const;
  }

  const after = readCaptureGeometry(track);
  return {
    status: exceedsLimits(after, limits) ? 'not-honored' : 'requested',
    before,
    after
  } as const;
};

export { limitScreenCapture };
