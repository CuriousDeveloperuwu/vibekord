import { StreamAudio } from '@/components/channel-view/voice/stream-audio';
import { useIsCurrentVoiceChannelSelected } from '@/features/server/channels/hooks';
import { useVoice } from '@/features/server/voice/hooks';
import { getPictureInPictureVideo } from '@/helpers/picture-in-picture';
import { useVoicePopout } from '@/helpers/voice-popout';
import type { TRemoteStreams } from '@/types';
import { StreamKind, type TPausableStreamKind } from '@sharkord/shared';
import { memo, useEffect, useMemo, useState } from 'react';
import type { TExternalStreamsMap } from './hooks/use-remote-streams';
import { useVolumeControl } from './volume-control-context';

type TPictureInPictureSource = {
  remoteId: number;
  kind: TPausableStreamKind;
};

const usePictureInPictureStream = () => {
  const [stream, setStream] = useState<MediaProvider | null>(null);

  useEffect(() => {
    const video = getPictureInPictureVideo();
    const sync = () =>
      setStream(
        document.pictureInPictureElement === video ? video.srcObject : null
      );

    sync();
    video.addEventListener('enterpictureinpicture', sync);
    video.addEventListener('leavepictureinpicture', sync);

    return () => {
      video.removeEventListener('enterpictureinpicture', sync);
      video.removeEventListener('leavepictureinpicture', sync);
    };
  }, []);

  return stream;
};

const findSource = (
  stream: MediaProvider,
  remoteUserStreams: TRemoteStreams,
  externalStreams: TExternalStreamsMap
): TPictureInPictureSource | undefined => {
  for (const [id, streams] of Object.entries(remoteUserStreams)) {
    if (streams[StreamKind.SCREEN] === stream)
      return { remoteId: +id, kind: StreamKind.SCREEN };
    if (streams[StreamKind.VIDEO] === stream)
      return { remoteId: +id, kind: StreamKind.VIDEO };
  }

  for (const [id, { videoStream }] of Object.entries(externalStreams)) {
    if (videoStream === stream)
      return { remoteId: +id, kind: StreamKind.EXTERNAL_VIDEO };
  }

  return undefined;
};

type TDetachedScreenAudioProps = {
  userId: number;
  stream: MediaStream;
};

const DetachedScreenAudio = memo(
  ({ userId, stream }: TDetachedScreenAudioProps) => {
    const { getOrCreateRefs } = useVoice();
    const { getUserScreenVolumeKey } = useVolumeControl();

    return (
      <StreamAudio
        audioRef={getOrCreateRefs(userId).screenShareAudioRef}
        stream={stream}
        volumeKey={getUserScreenVolumeKey(userId)}
      />
    );
  }
);

// A stream that is watched outside of the voice channel has no tile there. The tile
// normally keeps the video running and plays the sound, so both happen here instead.
const DetachedStreams = memo(() => {
  const { remoteUserStreams, externalStreams, setStreamVisible } = useVoice();
  const isChannelSelected = useIsCurrentVoiceChannelSelected();
  const isPoppedOut = !!useVoicePopout();
  const isStageShown = isChannelSelected || isPoppedOut;
  const pipStream = usePictureInPictureStream();
  const source = useMemo(
    () =>
      pipStream
        ? findSource(pipStream, remoteUserStreams, externalStreams)
        : undefined,
    [pipStream, remoteUserStreams, externalStreams]
  );
  const remoteId = source?.remoteId;
  const kind = source?.kind;

  useEffect(() => {
    if (remoteId === undefined || kind === undefined) return;

    setStreamVisible(remoteId, kind, true);

    return () => {
      setStreamVisible(remoteId, kind, false);
    };
  }, [remoteId, kind, setStreamVisible]);

  return Object.entries(remoteUserStreams).map(([id, streams]) => {
    const audio = streams[StreamKind.SCREEN_AUDIO];
    const isInPictureInPicture =
      !isStageShown && kind === StreamKind.SCREEN && remoteId === +id;

    if (!audio || !streams[StreamKind.SCREEN]) return null;
    if (!isInPictureInPicture) return null;

    return <DetachedScreenAudio key={id} userId={+id} stream={audio} />;
  });
});

export { DetachedStreams };
