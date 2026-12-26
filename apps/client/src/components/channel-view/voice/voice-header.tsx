import { ContentHeader } from '@/components/content-header';
import { ContentHeaderTitle } from '@/components/content-header/content-header-title';
import { PluginSlotRenderer } from '@/components/plugin-slot-renderer';
import {
  useChannelById,
  useIsCurrentVoiceChannelSelected
} from '@/features/server/channels/hooks';
import { PluginSlot } from '@sharkord/shared';
import { MEDIA_QUERY, useMediaQuery } from '@sharkord/ui';
import { Volume2 } from 'lucide-react';
import { memo, useMemo } from 'react';
import { VoiceButtons } from './voice-buttons';

type TVoiceHeaderProps = {
  channelId: number;
};

const VoiceHeader = memo(({ channelId }: TVoiceHeaderProps) => {
  const pluginProps = useMemo(() => ({ channelId }), [channelId]);
  const channel = useChannelById(channelId);
  const isCurrentVoiceChannelSelected = useIsCurrentVoiceChannelSelected();

  const isDesktop = useMediaQuery(MEDIA_QUERY.md);
  const plugins = (
    <PluginSlotRenderer
      slotId={PluginSlot.VOICE_CHANNEL_HEADER}
      props={pluginProps}
    />
  );

  return (
    <ContentHeader
      pluginActions={!isDesktop && plugins}
      actions={
        isCurrentVoiceChannelSelected && (
          <VoiceButtons currentVoiceChannelId={channelId} />
        )
      }
    >
      <ContentHeaderTitle icon={<Volume2 />}>
        {channel?.name}
      </ContentHeaderTitle>
      {isDesktop && plugins}
    </ContentHeader>
  );
});

export { VoiceHeader };
