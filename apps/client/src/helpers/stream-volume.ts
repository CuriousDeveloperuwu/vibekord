const MAX_STREAM_VOLUME = 200;
const DEFAULT_STREAM_VOLUME = 100;

const normalizeStreamVolume = (volume: number): number =>
  Number.isFinite(volume)
    ? Math.round(Math.min(MAX_STREAM_VOLUME, Math.max(0, volume)))
    : DEFAULT_STREAM_VOLUME;

const getStreamPlaybackLevels = (volume: number, boostAvailable: boolean) => {
  const ratio = normalizeStreamVolume(volume) / DEFAULT_STREAM_VOLUME;

  return {
    elementVolume: Math.min(1, ratio),
    gain: boostAvailable ? Math.max(1, ratio) : 1
  };
};

export {
  DEFAULT_STREAM_VOLUME,
  MAX_STREAM_VOLUME,
  getStreamPlaybackLevels,
  normalizeStreamVolume
};
