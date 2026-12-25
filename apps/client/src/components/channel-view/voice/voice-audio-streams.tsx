import { useVolumeControl } from '@/components/voice-provider/volume-control-context';
import {
  useCan,
  usePluginsEnabled,
  useVoiceUsersByChannelId
} from '@/features/server/hooks';
import { setUserSpeaking } from '@/features/server/voice/actions';
import { useSpeakingState } from '@/features/server/voice/hooks';
import { Permission } from '@sharkord/shared';
import { memo, useEffect } from 'react';
import { useVoiceRefs } from './hooks/use-voice-refs';
import { StreamAudio } from './stream-audio';

type TVoiceUserAudioStreamProps = {
  userId: number;
};

const PluginSpeaker = memo(({ userId }: TVoiceUserAudioStreamProps) => {
  const { isActivelySpeaking } = useSpeakingState(userId);

  useEffect(() => {
    if (!isActivelySpeaking) return;

    setUserSpeaking(userId, true);

    return () => {
      setUserSpeaking(userId, false);
    };
  }, [userId, isActivelySpeaking]);

  return null;
});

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
  const enabled = usePluginsEnabled();
  const can = useCan();

  return (
    <>
      {enabled &&
        can(Permission.USE_PLUGINS) &&
        voiceUsers.map(({ id }) => <PluginSpeaker key={id} userId={id} />)}

      {voiceUsers.map((voiceUser) => (
        <VoiceUserAudioStream key={voiceUser.id} userId={voiceUser.id} />
      ))}
    </>
  );
});

export { VoiceAudioStreams };
