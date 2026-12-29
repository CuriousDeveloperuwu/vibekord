import { setSelectedChannelId } from '@/features/server/channels/actions';
import { useChannelCan } from '@/features/server/hooks';
import { leaveVoice } from '@/features/server/voice/actions';
import { useVoice } from '@/features/server/voice/hooks';
import { closeVoicePopout } from '@/helpers/voice-popout';
import { cn } from '@/lib/utils';
import { ChannelPermission } from '@sharkord/shared';
import { IconButton } from '@sharkord/ui';
import {
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  PhoneOff,
  Undo2
} from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';

type TPopoutControlsProps = {
  channelId: number;
};

// Without tooltips: they would open in the main window
const PopoutControls = memo(({ channelId }: TPopoutControlsProps) => {
  const { t } = useTranslation(['sidebar', 'topbar']);
  const channelCan = useChannelCan(channelId);
  const { ownVoiceState, toggleMic, toggleSound } = useVoice();
  const { micMuted, soundMuted, serverMuted } = ownVoiceState;

  const handleLeave = useCallback(
    () => leaveVoice({ reason: 'user_disconnect_button' }),
    []
  );
  const handleReturn = useCallback(() => {
    setSelectedChannelId(channelId);
    closeVoicePopout();
  }, [channelId]);

  const micLabel = micMuted ? t('unmuteMic') : t('muteMic');
  const soundLabel = soundMuted ? t('undeafen') : t('deafen');

  return (
    <div className="flex shrink-0 items-center justify-center gap-2 border-t border-border bg-card p-1">
      <IconButton
        icon={micMuted ? MicOff : Mic}
        variant="ghost"
        onClick={toggleMic}
        disabled={
          !channelCan(ChannelPermission.SPEAK) || soundMuted || serverMuted
        }
        aria-label={micLabel}
        title={micLabel}
        className={cn('size-8', micMuted && 'text-red-500')}
      />
      <IconButton
        icon={soundMuted ? HeadphoneOff : Headphones}
        variant="ghost"
        onClick={toggleSound}
        aria-label={soundLabel}
        title={soundLabel}
        className={cn('size-8', soundMuted && 'text-red-500')}
      />
      <IconButton
        icon={Undo2}
        variant="ghost"
        onClick={handleReturn}
        aria-label={t('topbar:closeVoicePopout')}
        title={t('topbar:closeVoicePopout')}
        className="size-8"
      />
      <IconButton
        icon={PhoneOff}
        variant="ghost"
        onClick={handleLeave}
        aria-label={t('disconnectVoice')}
        title={t('disconnectVoice')}
        className="size-8 text-red-500"
      />
    </div>
  );
});

export { PopoutControls };
