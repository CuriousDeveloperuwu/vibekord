import { useFullscreenElement } from '@/components/channel-view/voice/hooks/use-fullscreen';
import { useVoicePopout } from '@/helpers/voice-popout';

/** where to draw what belongs to the call, while it is in its own window */
const useVoicePopoutContainer = () => {
  const popout = useVoicePopout();
  const fullscreen = useFullscreenElement(popout?.document);

  return fullscreen ?? popout?.document.body;
};

export { useVoicePopoutContainer };
