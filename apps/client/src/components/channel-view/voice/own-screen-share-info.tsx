import { useNativeCaptureStats } from '@/components/voice-provider/hooks/use-native-capture-stats';
import { useVoiceStats } from '@/components/voice-provider/stats-context';
import { memo, type RefObject } from 'react';
import { StreamInfo } from './stream-info';

type TOwnScreenShareInfoProps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  isNativePreview: boolean;
  qualityLabel: string | null | undefined;
};

const OwnScreenShareInfo = memo(
  ({ videoRef, isNativePreview, qualityLabel }: TOwnScreenShareInfoProps) => {
    const { screenShare } = useVoiceStats();
    const nativeStats = useNativeCaptureStats();

    return (
      <StreamInfo
        videoRef={videoRef}
        preferPresentedFrames={isNativePreview}
        encodedFrameRate={nativeStats?.encodedFps}
        mimeType={nativeStats?.codec.toUpperCase() ?? screenShare?.codec}
        qualityLabel={qualityLabel}
      />
    );
  }
);

export { OwnScreenShareInfo };
