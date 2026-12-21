import {
  setAlwaysShowVoiceControls,
  setHideNonVideoParticipants,
  setHideOwnScreenShare,
  setHidePausedStreams,
  setShowUserBannersInVoice
} from '@/features/server/voice/actions';
import {
  useAlwaysShowVoiceControls,
  useHideNonVideoParticipants,
  useHideOwnScreenShare,
  useHidePausedStreams,
  useShowUserBannersInVoice
} from '@/features/server/voice/hooks';
import {
  setHideVoiceGames,
  useLocalVoicePreferences
} from '@/helpers/local-voice-preferences';
import {
  Button,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
  Tooltip
} from '@sharkord/ui';
import { Settings } from 'lucide-react';
import { memo, useCallback, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useFullscreenPortalContainer } from './hooks/use-fullscreen';

type TVoiceOptionsControllerProps = {
  placement?: 'top' | 'bottom';
  onOpenChange?: (open: boolean) => void;
  hiddenPausedCount?: number;
};

const VoiceOptionsController = memo((props: TVoiceOptionsControllerProps) => {
  const { placement = 'top', onOpenChange, hiddenPausedCount = 0 } = props;
  const id = useId();
  const fullscreenContainer = useFullscreenPortalContainer();
  const { t } = useTranslation(['topbar', 'common']);
  const hideNonVideoParticipants = useHideNonVideoParticipants();
  const { hideVoiceGames } = useLocalVoicePreferences();
  const hidePausedStreams = useHidePausedStreams();
  const showUserBanners = useShowUserBannersInVoice();
  const hideOwnScreenShare = useHideOwnScreenShare();
  const alwaysShowVoiceControls = useAlwaysShowVoiceControls();

  const handleToggleHideNonVideo = useCallback((checked: boolean) => {
    setHideNonVideoParticipants(checked);
  }, []);

  const handleToggleShowUserBanners = useCallback((checked: boolean) => {
    setShowUserBannersInVoice(checked);
  }, []);

  const handleToggleHideOwnScreenShare = useCallback((checked: boolean) => {
    setHideOwnScreenShare(checked);
  }, []);

  const handleToggleAlwaysShowVoiceControls = useCallback(
    (checked: boolean) => {
      setAlwaysShowVoiceControls(checked);
    },
    []
  );

  return (
    <Popover onOpenChange={onOpenChange}>
      <Tooltip content={t('voiceOptions')}>
        <PopoverTrigger asChild>
          {placement === 'bottom' ? (
            <Button
              variant="ghost"
              size="icon"
              className="rounded size-8 hover:bg-muted/60"
              aria-label={t('voiceOptions')}
            >
              <Settings className="size-4" />
            </Button>
          ) : (
            <IconButton
              icon={Settings}
              variant="ghost"
              size="sm"
              aria-label={t('voiceOptions')}
            />
          )}
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        align={placement === 'bottom' ? 'center' : 'end'}
        side={placement === 'bottom' ? 'top' : 'bottom'}
        className="w-80"
        container={fullscreenContainer}
      >
        <div className="space-y-3">
          <h4 className="font-medium text-sm cursor-default mb-3">
            {t('voiceOptions')}
          </h4>

          <div className="flex items-center justify-between space-x-3">
            <label
              htmlFor={`${id}-hide-voice-games`}
              className="text-sm cursor-pointer flex-1"
            >
              {t('common:hideVoiceGames')}
            </label>
            <Switch
              id={`${id}-hide-voice-games`}
              checked={hideVoiceGames}
              onCheckedChange={setHideVoiceGames}
            />
          </div>

          <div className="flex items-center justify-between space-x-3">
            <span
              onClick={() =>
                handleToggleHideNonVideo(!hideNonVideoParticipants)
              }
              className="text-sm text-foreground cursor-pointer select-none flex-1"
            >
              {t('hideNonVideoParticipants')}
            </span>
            <Switch
              id={`${id}-hide-non-video`}
              checked={hideNonVideoParticipants}
              onCheckedChange={handleToggleHideNonVideo}
            />
          </div>

          <div className="flex items-center justify-between space-x-3">
            <label
              htmlFor={`${id}-hide-paused-streams`}
              className="text-sm text-foreground cursor-pointer select-none flex-1"
            >
              {t('common:hidePausedStreams')}
              {hiddenPausedCount > 0 && (
                <span
                  className="block text-xs text-muted-foreground"
                  aria-live="polite"
                >
                  {t('common:hiddenPausedStreams', {
                    count: hiddenPausedCount
                  })}
                </span>
              )}
            </label>
            <Switch
              id={`${id}-hide-paused-streams`}
              checked={hidePausedStreams}
              onCheckedChange={setHidePausedStreams}
            />
          </div>

          <div className="flex items-center justify-between space-x-3">
            <span
              onClick={() => handleToggleShowUserBanners(!showUserBanners)}
              className="text-sm text-foreground cursor-pointer select-none flex-1"
            >
              {t('displayUserBanners')}
            </span>
            <Switch
              id={`${id}-show-user-banners`}
              checked={showUserBanners}
              onCheckedChange={handleToggleShowUserBanners}
            />
          </div>

          <div className="flex items-center justify-between space-x-3">
            <span
              onClick={() =>
                handleToggleAlwaysShowVoiceControls(!alwaysShowVoiceControls)
              }
              className="text-sm text-foreground cursor-pointer select-none flex-1"
            >
              {t('alwaysShowVoiceControls')}
            </span>
            <Switch
              id={`${id}-always-show-voice-controls`}
              checked={alwaysShowVoiceControls}
              onCheckedChange={handleToggleAlwaysShowVoiceControls}
            />
          </div>

          <div className="flex items-center justify-between space-x-3">
            <span
              onClick={() =>
                handleToggleHideOwnScreenShare(!hideOwnScreenShare)
              }
              className="text-sm text-foreground cursor-pointer select-none flex-1"
            >
              {t('hideOwnScreenShare')}
            </span>
            <Switch
              id={`${id}-hide-own-screen-share`}
              checked={hideOwnScreenShare}
              onCheckedChange={handleToggleHideOwnScreenShare}
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
});

VoiceOptionsController.displayName = 'VoiceOptionsController';

export { VoiceOptionsController };
