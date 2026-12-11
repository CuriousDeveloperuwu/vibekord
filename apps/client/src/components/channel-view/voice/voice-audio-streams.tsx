import { useVolumeControl } from '@/components/voice-provider/volume-control-context';
import { useVoiceUsersByChannelId } from '@/features/server/hooks';
import { memo } from 'react';
import { useVoiceRefs } from './hooks/use-voice-refs';
import { StreamAudio } from './stream-audio';

type TVoiceUserAudioStreamProps = {
  userId: number;
};

const VoiceUserAudioStream = memo(({ userId }: TVoiceUserAudioStreamProps) => {
  const { audioRef, audioStream } = useVoiceRefs(userId);
  const { getUserVolumeKey } = useVolumeControl();

  return audioStream ? (
    <StreamAudio
      audioRef={audioRef}
      stream={audioStream}
      volumeKey={getUserVolumeKey(userId)}
      data-user-id={userId}
    />
  ) : null;
});

type TVoiceAudioStreamsProps = {
  channelId: number;
};

const VoiceAudioStreams = memo(({ channelId }: TVoiceAudioStreamsProps) => {
  const voiceUsers = useVoiceUsersByChannelId(channelId);

  return (
    <>
      {voiceUsers.map((voiceUser) => (
        <VoiceUserAudioStream key={voiceUser.id} userId={voiceUser.id} />
      ))}
    </>
  );
});

export { VoiceAudioStreams };
