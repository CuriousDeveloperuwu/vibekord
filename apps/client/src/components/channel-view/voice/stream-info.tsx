import { memo, type RefObject } from 'react';
import { useVideoStats } from './hooks/use-video-stats';
import { getStreamInfoText } from './stream-info-text';

type TStreamInfoProps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  preferPresentedFrames?: boolean;
  encodedFrameRate?: number;
  mimeType: string | undefined;
  qualityLabel: string | null | undefined;
};

const StreamInfo = memo(
  ({
    videoRef,
    preferPresentedFrames,
    encodedFrameRate,
    mimeType,
    qualityLabel
  }: TStreamInfoProps) => {
    const video = useVideoStats(videoRef, true, preferPresentedFrames);
    const text = getStreamInfoText({
      mimeType,
      video,
      encodedFrameRate,
      qualityLabel
    });

    if (!text) return null;

    return (
      <span className="text-muted-foreground text-xs ml-2 leading-none">
        {text}
      </span>
    );
  }
);

export { StreamInfo };
