type TProgress = {
  elapsedMs: number;
  encodedFrames: number;
  sentBytes: number;
  attemptedFrames: number;
  laggedFrames: number;
};

// One second alone jitters by a frame, a longer window hides real drops.
const WINDOW_MS = 3000;

const parseNativeProgress = (line: string): TProgress | undefined => {
  const match =
    /^managed\tprogress\t(\d{1,15})\t(\d{1,15})\t(\d{1,15})\t(\d{1,15})\t(\d{1,15})$/.exec(
      line
    );
  if (!match) return;
  const [
    elapsedMs = 0,
    encodedFrames = 0,
    sentBytes = 0,
    attemptedFrames = 0,
    laggedFrames = 0
  ] = match.slice(1).map(Number);
  return {
    elapsedMs,
    encodedFrames,
    sentBytes,
    attemptedFrames,
    laggedFrames
  };
};

const createNativeProgressMeter = () => {
  let samples: TProgress[] = [
    {
      elapsedMs: 0,
      encodedFrames: 0,
      sentBytes: 0,
      attemptedFrames: 0,
      laggedFrames: 0
    }
  ];

  return {
    observe: (sample: TProgress) => {
      const last = samples.at(-1);
      if (last && sample.elapsedMs <= last.elapsedMs) return;
      samples = [
        ...samples.filter(
          ({ elapsedMs }) => sample.elapsedMs - elapsedMs <= WINDOW_MS + 500
        ),
        sample
      ];
      // a late report still needs the sample before it
      if (samples.length === 1 && last) samples.unshift(last);
      const first = samples[0]!;
      const seconds = (sample.elapsedMs - first.elapsedMs) / 1000;
      const perSecond = (value: number) =>
        Math.max(0, Math.round(value / seconds));

      return {
        encodedFps: perSecond(sample.encodedFrames - first.encodedFrames),
        sentKbps: perSecond(((sample.sentBytes - first.sentBytes) * 8) / 1000)
      };
    }
  };
};

export { createNativeProgressMeter, parseNativeProgress };
