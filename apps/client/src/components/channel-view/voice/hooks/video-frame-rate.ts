type TFrameSample = {
  total: number;
  dropped: number;
  at: number;
};

const isFrameSampleValid = ({ total, dropped, at }: TFrameSample) =>
  Number.isSafeInteger(total) &&
  Number.isSafeInteger(dropped) &&
  total >= dropped &&
  dropped >= 0 &&
  Number.isFinite(at);

const getVideoFrameRate = (first: TFrameSample, last: TFrameSample) => {
  if (!isFrameSampleValid(first) || !isFrameSampleValid(last)) return null;
  const elapsed = last.at - first.at;
  const total = last.total - first.total;
  const dropped = last.dropped - first.dropped;
  if (elapsed <= 0 || total < 0 || dropped < 0 || dropped > total) return null;
  return Math.round(((total - dropped) * 1000) / elapsed);
};

const readPlaybackFrames = (
  video: Pick<HTMLVideoElement, 'getVideoPlaybackQuality'>,
  at: number
): TFrameSample | null => {
  try {
    if (typeof video.getVideoPlaybackQuality !== 'function') return null;
    const quality = video.getVideoPlaybackQuality();
    const sample = {
      total: quality.totalVideoFrames,
      dropped: quality.droppedVideoFrames,
      at
    };
    return sample.total > 0 && isFrameSampleValid(sample) ? sample : null;
  } catch {
    return null;
  }
};

export { getVideoFrameRate, readPlaybackFrames };
export type { TFrameSample };
