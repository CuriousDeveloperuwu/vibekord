import { VoiceChannel } from '@/components/channel-view/voice';
import { VoiceHeader } from '@/components/channel-view/voice/voice-header';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { closeVoicePopout, useVoicePopout } from '@/helpers/voice-popout';
import { PortalContainerProvider } from '@sharkord/ui';
import { memo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useVoicePopoutContainer } from './use-voice-popout-container';

const VoicePopout = memo(() => {
  const popout = useVoicePopout();
  const container = useVoicePopoutContainer();
  const channelId = useCurrentVoiceChannelId();

  useEffect(() => {
    if (channelId === undefined) closeVoicePopout();
  }, [channelId]);

  useEffect(() => {
    // the window would stay behind without anything that draws into it
    window.addEventListener('pagehide', closeVoicePopout);

    return () => {
      window.removeEventListener('pagehide', closeVoicePopout);
      closeVoicePopout();
    };
  }, []);

  if (!popout || !container || channelId === undefined) return null;

  return createPortal(
    <PortalContainerProvider value={container}>
      <div
        data-testid="voice-popout"
        className="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground"
      >
        <VoiceHeader channelId={channelId} />
        <VoiceChannel key={channelId} channelId={channelId} />
      </div>
    </PortalContainerProvider>,
    popout.document.body
  );
});

export { VoicePopout };
