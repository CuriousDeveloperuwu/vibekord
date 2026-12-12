export type TMicrophoneCalibration = {
  gainDb: number;
  noiseGateThresholdDb: number;
};

export const suggestMicrophoneCalibration = (
  quietDb: number[],
  speechDb: number[],
  speechPeak: number
): TMicrophoneCalibration | null => {
  if (
    quietDb.length < 20 ||
    speechDb.length < 20 ||
    !quietDb.every(Number.isFinite) ||
    !speechDb.every(Number.isFinite) ||
    !Number.isFinite(speechPeak) ||
    speechPeak <= 0 ||
    speechPeak >= 0.999
  ) {
    return null;
  }

  const sortedQuiet = [...quietDb].sort((a, b) => a - b);
  const sortedSpeech = [...speechDb].sort((a, b) => a - b);
  const floor = sortedQuiet[Math.floor(sortedQuiet.length * 0.8)]!;
  const speech = sortedSpeech[Math.floor(sortedSpeech.length * 0.75)]!;
  if (speech < -52 || speech - floor < 12) return null;

  const peakDb = 20 * Math.log10(speechPeak);
  const gainDb = Math.max(
    -24,
    Math.min(12, Math.floor(Math.min(-22 - speech, -3 - peakDb)))
  );

  // the existing gate sees the signal after microphone gain
  const noiseGateThresholdDb = Math.max(
    -70,
    Math.min(-3, Math.round(floor + gainDb + 6))
  );
  return { gainDb, noiseGateThresholdDb };
};
