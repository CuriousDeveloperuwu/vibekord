import { useVolumeControl } from '@/components/voice-provider/volume-control-context';
import { useVoiceChannelExternalStreamsList } from '@/features/server/voice/hooks';
import { memo } from 'react';
import { useVoiceRefs } from './hooks/use-voice-refs';
import { StreamAudio } from './stream-audio';

type TExternalAudioStreamProps = {
  streamId: number;
  pluginId: string;
  streamKey: string;
};

const ExternalAudioStream = memo(
  ({ streamId, pluginId, streamKey }: TExternalAudioStreamProps) => {
    const { externalAudioRef, externalAudioStream } = useVoiceRefs(streamId, {
      pluginId,
      streamKey
    });
    const { getExternalVolumeKey } = useVolumeControl();

    return externalAudioStream ? (
      <StreamAudio
        audioRef={externalAudioRef}
        stream={externalAudioStream}
        volumeKey={getExternalVolumeKey(pluginId, streamKey)}
        data-stream-id={streamId}
      />
    ) : null;
  }
);

type TExternalAudioStreamsProps = {
  channelId: number;
};

const ExternalAudioStreams = memo(
  ({ channelId }: TExternalAudioStreamsProps) => {
    const externalStreams = useVoiceChannelExternalStreamsList(channelId);

    return externalStreams.map((stream) => (
      <ExternalAudioStream
        key={stream.streamId}
        streamId={stream.streamId}
        pluginId={stream.pluginId}
        streamKey={stream.key}
      />
    ));
  }
);

export { ExternalAudioStreams };
