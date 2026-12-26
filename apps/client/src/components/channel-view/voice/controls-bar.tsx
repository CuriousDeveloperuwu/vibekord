import { Protect } from '@/components/protect';
import { CoinflipButton } from '@/components/voice-minigames';
import { useIsCurrentVoiceChannelSelected } from '@/features/server/channels/hooks';
import { useChannelCan } from '@/features/server/hooks';
import { leaveVoice } from '@/features/server/voice/actions';
import {
  useAlwaysShowVoiceControls,
  useOwnVoiceState,
  useVoice
} from '@/features/server/voice/hooks';
import { cn } from '@/lib/utils';
import { ChannelPermission, Permission } from '@sharkord/shared';
import { Button, Tooltip } from '@sharkord/ui';
import {
  HeadphoneOff,
  Headphones,
  Maximize,
  Mic,
  MicOff,
  Minimize,
  Monitor,
  PhoneOff,
  ScreenShareOff,
  Video,
  VideoOff
} from 'lucide-react';
import { memo, useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ControlToggleButton } from './control-toggle-button';
import { ReactionsButton } from './reactions-button';
import { ScreenShareActionMenu } from './screen-share-action-menu';
import { VoiceOptionsController } from './voice-options-controller';

type TControlsBarProps = {
  channelId: number;
  isGridFullscreen: boolean;
  onToggleGridFullscreen: () => void;
  hiddenPausedCount: number;
};

const ControlsBar = memo((props: TControlsBarProps) => {
  const {
    channelId,
    isGridFullscreen,
    onToggleGridFullscreen,
    hiddenPausedCount
  } = props;
  const { t } = useTranslation('common');
  const [voiceOptionsOpen, setVoiceOptionsOpen] = useState(false);
  const [shareOptionsOpen, setShareOptionsOpen] = useState(false);
  const {
    toggleMic,
    toggleSound,
    toggleWebcam,
    toggleScreenShare,
    switchScreenShare,
    isScreenShareSupported
  } = useVoice();
  const ownVoiceState = useOwnVoiceState();
  const channelCan = useChannelCan(channelId);
  const alwaysShowControls = useAlwaysShowVoiceControls();
  const isConnectedToThisChannel = useIsCurrentVoiceChannelSelected();

  const permissions = useMemo(
    () => ({
      canSpeak: channelCan(ChannelPermission.SPEAK),
      canWebcam: channelCan(ChannelPermission.WEBCAM),
      canShareScreen: channelCan(ChannelPermission.SHARE_SCREEN)
    }),
    [channelCan]
  );

  const barClass = isGridFullscreen
    ? 'absolute bottom-0 left-0 right-0 z-30 transition-opacity duration-200'
    : alwaysShowControls
      ? 'relative -mt-3'
      : 'absolute bottom-0 left-0 right-0 transition-all duration-300 ease-in-out invisible opacity-0 translate-y-4 group-hover/voice-stage:visible group-hover/voice-stage:opacity-100 group-hover/voice-stage:translate-y-0 pointer-coarse:visible pointer-coarse:opacity-100 pointer-coarse:translate-y-0';

  const handleLeaveVoice = useCallback(() => {
    leaveVoice();
  }, []);

  return (
    <div
      data-voice-overlay
      className={cn(
        'flex justify-center items-center pointer-events-none gap-2 p-3 max-sm:gap-1 max-sm:px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]',
        barClass,
        // sideways the height is scarce, so the bar stands next to the tiles
        'phone-landscape:static phone-landscape:mt-0 phone-landscape:shrink-0 phone-landscape:flex-col phone-landscape:gap-1 phone-landscape:p-1 phone-landscape:pb-[env(safe-area-inset-bottom)]',
        (voiceOptionsOpen ||
          (ownVoiceState.sharingScreen && shareOptionsOpen)) &&
          'visible opacity-100 translate-y-0'
      )}
    >
      <div
        className={cn(
          'flex min-w-0 flex-wrap justify-center items-center pointer-events-auto p-1.5',
          'gap-1 max-sm:gap-0.5 max-sm:p-1 sm:gap-2 rounded border shadow-xl',
          'bg-card border-border/50',
          'phone-landscape:grid phone-landscape:grid-cols-2 phone-landscape:p-1'
        )}
      >
        <ControlToggleButton
          enabled={ownVoiceState.micMuted}
          enabledLabel="Unmute"
          disabledLabel="Mute"
          enabledIcon={MicOff}
          disabledIcon={Mic}
          enabledClassName="bg-red-500/20 text-red-500 hover:bg-red-500/30 hover:text-red-500"
          onClick={toggleMic}
          disabled={
            !permissions.canSpeak ||
            ownVoiceState.soundMuted ||
            ownVoiceState.serverMuted
          }
        />

        <ControlToggleButton
          enabled={ownVoiceState.soundMuted}
          enabledLabel="Undeafen"
          disabledLabel="Deafen"
          enabledIcon={HeadphoneOff}
          disabledIcon={Headphones}
          enabledClassName="bg-red-500/20 text-red-500 hover:bg-red-500/30 hover:text-red-500"
          onClick={toggleSound}
        />

        <div className="h-8 border-r-2 border-border max-sm:hidden phone-landscape:hidden" />

        <ControlToggleButton
          enabled={ownVoiceState.webcamEnabled}
          enabledLabel="Stop Video"
          disabledLabel="Start Video"
          enabledIcon={Video}
          disabledIcon={VideoOff}
          enabledClassName="bg-green-500/20 text-green-500 hover:bg-green-500/30 hover:text-green-500"
          onClick={toggleWebcam}
          disabled={!permissions.canWebcam}
        />

        {isScreenShareSupported &&
          (ownVoiceState.sharingScreen ? (
            <ScreenShareActionMenu
              canSwitch={permissions.canShareScreen}
              native={!!ownVoiceState.nativeScreenShare}
              switchSource={switchScreenShare}
              stop={toggleScreenShare}
              onOpenChange={setShareOptionsOpen}
            >
              <Button
                variant="ghost"
                size="icon"
                className="rounded size-8 bg-blue-500/20 text-blue-500 hover:bg-blue-500/30 hover:text-blue-500"
                aria-label={t('screenShareActions')}
              >
                <ScreenShareOff className="size-4" />
              </Button>
            </ScreenShareActionMenu>
          ) : (
            <ControlToggleButton
              enabled={false}
              enabledLabel={t('stopScreenShare')}
              disabledLabel="Share Screen"
              enabledIcon={ScreenShareOff}
              disabledIcon={Monitor}
              enabledClassName="bg-blue-500/20 text-blue-500 hover:bg-blue-500/30 hover:text-blue-500"
              onClick={toggleScreenShare}
              disabled={!permissions.canShareScreen}
            />
          ))}

        <div className="h-8 border-r-2 border-border max-sm:hidden phone-landscape:hidden" />

        <ControlToggleButton
          enabled={isGridFullscreen}
          enabledLabel={t('exitGridFullscreen')}
          disabledLabel={t('enterGridFullscreen')}
          enabledIcon={Minimize}
          disabledIcon={Maximize}
          enabledClassName="bg-muted hover:bg-muted/80"
          onClick={onToggleGridFullscreen}
        />

        <VoiceOptionsController
          placement="bottom"
          onOpenChange={setVoiceOptionsOpen}
          hiddenPausedCount={hiddenPausedCount}
        />

        {isConnectedToThisChannel && (
          <Protect permission={Permission.SEND_VOICE_REACTION}>
            <div className="h-8 border-r-2 border-border max-sm:hidden phone-landscape:hidden" />

            <ReactionsButton />
            <CoinflipButton />
          </Protect>
        )}
      </div>
      <Tooltip content="Disconnect">
        <Button
          className={cn(
            'inline-flex h-auto self-stretch min-w-11 phone-landscape:h-9 items-center justify-center rounded px-3 border border-border',
            'pointer-events-auto text-white shadow-xl transition-all',
            'bg-[#ec4245] hover:bg-[#da373c]'
          )}
          onClick={handleLeaveVoice}
          aria-label="Disconnect"
        >
          <PhoneOff className="size-4" fill="currentColor" />
        </Button>
      </Tooltip>
    </div>
  );
});

export { ControlsBar };
