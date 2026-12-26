// Everything in dBFS. Remote speech without background noise is recognized from
// about a whisper, constant noise raises the bar up to a fixed limit.
const LOWEST_NOISE_DB = -75;
const HIGHEST_NOISE_DB = -52;
const NOISE_RISE_DB_PER_SECOND = 3;
const ABOVE_NOISE_DB = 10;
const LOWEST_THRESHOLD_DB = -58;
// Bridges syllables and short pauses, so the ring does not flicker.
const HOLD_MS = 350;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

// Works on the waveform: averaging a spectrum up to 24 kHz would bury a voice.
const getLevelDb = (samples: Float32Array) => {
  if (samples.length === 0) return -Infinity;

  let sum = 0;
  let squares = 0;

  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i]!;

    sum += sample;
    squares += sample * sample;
  }

  const mean = sum / samples.length;
  const variance = squares / samples.length - mean * mean;

  return variance > 0 ? 10 * Math.log10(variance) : -Infinity;
};

const createSpeakingDetector = () => {
  let noiseDb = LOWEST_NOISE_DB;
  let lastAt: number | undefined;
  let heardAt = -Infinity;

  return {
    observe: (levelDb: number, at: number) => {
      const seconds = lastAt === undefined ? 0 : (at - lastAt) / 1000;
      lastAt = at;

      // drops to the quietest moment at once and only rises slowly
      noiseDb = clamp(
        Math.min(levelDb, noiseDb + NOISE_RISE_DB_PER_SECOND * seconds),
        LOWEST_NOISE_DB,
        HIGHEST_NOISE_DB
      );

      if (levelDb >= Math.max(LOWEST_THRESHOLD_DB, noiseDb + ABOVE_NOISE_DB))
        heardAt = at;

      return at - heardAt < HOLD_MS;
    }
  };
};

export { HOLD_MS, createSpeakingDetector, getLevelDb };
