type TStreamInfoText = {
  mimeType?: string;
  video?: { width: number; height: number; frameRate: number } | null;
  // measured at the encoder, takes precedence over presented frames
  encodedFrameRate?: number;
  qualityLabel?: string | null;
};

const getStreamInfoText = ({
  mimeType,
  video,
  encodedFrameRate,
  qualityLabel
}: TStreamInfoText) => {
  const parts: string[] = [];
  const frameRate = encodedFrameRate ?? video?.frameRate;

  if (mimeType) parts.push(mimeType.split('/')[1] ?? mimeType);
  if (video) parts.push(`${video.width}x${video.height}`);
  // a measured stall of the encoder is worth showing, an empty sample is not
  if (encodedFrameRate !== undefined || (frameRate ?? 0) > 0)
    parts.push(`${frameRate}fps`);
  if (qualityLabel) parts.push(`(${qualityLabel})`);

  return parts.join(' ');
};

export { getStreamInfoText };
