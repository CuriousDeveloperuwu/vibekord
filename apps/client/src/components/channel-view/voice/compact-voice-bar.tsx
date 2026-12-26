import { setSelectedChannelId } from '@/features/server/channels/actions';
import {
  useChannelById,
  useCurrentVoiceChannelId,
  useIsCurrentVoiceChannelSelected
} from '@/features/server/channels/hooks';
import { useChannelCan } from '@/features/server/hooks';
import { leaveVoice } from '@/features/server/voice/actions';
import { useVoice } from '@/features/server/voice/hooks';
import { cn } from '@/lib/utils';
import { ChannelPermission } from '@sharkord/shared';
import { IconButton } from '@sharkord/ui';
import {
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  PhoneOff,
  Volume2
} from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';

const NO_CHANNEL = -1;

// Keeps a running call in reach on a phone while something else is open
const CompactVoiceBar = memo(() => {
  const { t } = useTranslation('sidebar');
  const channelId = useCurrentVoiceChannelId();
  const channel = useChannelById(channelId ?? NO_CHANNEL);
  const isSelected = useIsCurrentVoiceChannelSelected();
  const channelCan = useChannelCan(channelId);
  const { ownVoiceState, toggleMic, toggleSound } = useVoice();
  const { micMuted, soundMuted, serverMuted } = ownVoiceState;

  const handleOpen = useCallback(
    () => setSelectedChannelId(channelId),
    [channelId]
  );
  const handleLeave = useCallback(
    () => leaveVoice({ reason: 'user_disconnect_button' }),
    []
  );

  if (!channelId || isSelected) return null;

  return (
    <div
      data-testid="compact-voice-bar"
      className="flex h-11 shrink-0 items-center gap-1 border-b border-border bg-secondary/50 pr-1 md:hidden phone-landscape:h-10"
    >
      <button
        type="button"
        onClick={handleOpen}
        className="flex h-full min-w-0 flex-1 items-center gap-2 px-3 text-sm font-medium text-green-600"
      >
        <Volume2 className="size-4 shrink-0" />
        <span className="truncate">{channel?.name}</span>
      </button>
      <IconButton
        icon={micMuted ? MicOff : Mic}
        variant="ghost"
        onClick={toggleMic}
        disabled={
          !channelCan(ChannelPermission.SPEAK) || soundMuted || serverMuted
        }
        aria-label={micMuted ? t('unmuteMic') : t('muteMic')}
        className={cn('size-10', micMuted && 'text-red-500')}
      />
      <IconButton
        icon={soundMuted ? HeadphoneOff : Headphones}
        variant="ghost"
        onClick={toggleSound}
        aria-label={soundMuted ? t('undeafen') : t('deafen')}
        className={cn('size-10', soundMuted && 'text-red-500')}
      />
      <IconButton
        icon={PhoneOff}
        variant="ghost"
        onClick={handleLeave}
        aria-label={t('disconnectVoice')}
        className="size-10 text-red-500"
      />
    </div>
  );
});

export { CompactVoiceBar };
