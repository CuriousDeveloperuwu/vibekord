import { StreamContextMenu } from '@/components/left-sidebar/stream-context-menu';
import { useVolumeControl } from '@/components/voice-provider/volume-control-context';
import { useWebRtcSimulcastEnabled } from '@/features/server/hooks';
import { useOwnUserId, useUserById } from '@/features/server/users/hooks';
import {
  useNativeScreenContent,
  useOwnVoiceState,
  useVoice
} from '@/features/server/voice/hooks';
import { useIsHovered } from '@/hooks/use-is-hovered';
import { useStreamQualityData } from '@/hooks/use-stream-quality-data';
import { cn } from '@/lib/utils';
import { StreamKind } from '@sharkord/shared';
import { IconButton } from '@sharkord/ui';
import { Lock, Monitor } from 'lucide-react';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CardTheme } from './card-theme';
import {
  cardBadgeClass,
  cardControlClass,
  cardControlsClass,
  cardDensity
} from './helpers';
import { HighlightButton } from './highlights/highlight-button';
import { useFullscreenPortalContainer } from './hooks/use-fullscreen';
import { useStreamVisibility } from './hooks/use-stream-visibility';
import { useVoiceRefs } from './hooks/use-voice-refs';
import { OwnScreenShareInfo } from './own-screen-share-info';
import { PauseButton } from './pause-button';
import { PausedStreamOverlay } from './paused-stream-overlay';
import { PictureInPictureButton } from './picture-in-picture-button';
import { QualityButton } from './quality-button';
import { SourceLossOverlay } from './source-loss-overlay';
import { StreamAudio } from './stream-audio';
import { StreamInfo } from './stream-info';
import { defaultPresentation } from './stream-presentation/model';
import { useStreamPresentation } from './stream-presentation/preferences';
import { PresentationButton } from './stream-presentation/presentation-button';
import { StreamPresentation } from './stream-presentation/stream-presentation';
import { UnplayableStreamOverlay } from './unplayable-stream-overlay';
import { StreamVolumeSlider } from './volume-button';

type TScreenShareCardProps = {
  userId: number;
  isPinned?: boolean;
  className?: string;
  isAnyCardPinned?: boolean;
  graceSeconds?: number;
};

const ScreenShareCard = memo(
  ({
    userId,
    isPinned = false,
    className,
    isAnyCardPinned = false,
    graceSeconds
  }: TScreenShareCardProps) => {
    const user = useUserById(userId);
    const { t } = useTranslation('common');
    const ownUserId = useOwnUserId();
    const { getUserScreenVolumeKey } = useVolumeControl();
    const isOwnUser = ownUserId === userId;
    const { nativeScreenShare, soundMuted } = useOwnVoiceState();
    const webRtcSimulcastEnabled = useWebRtcSimulcastEnabled();
    const volumeKey = getUserScreenVolumeKey(userId);
    const { prefs: presentation, update: updatePresentation } =
      useStreamPresentation(volumeKey);
    const [presentationFallback, setPresentationFallback] = useState(false);
    const [cropActive, setCropActive] = useState(false);
    const [highlightEditing, setHighlightEditing] = useState(false);
    const contentSize = useNativeScreenContent(userId);

    const isCompact = isAnyCardPinned && !isPinned;
    const density = cardDensity(isCompact);

    const {
      screenShareRef,
      screenShareAudioRef,
      screenShareStream,
      screenShareAudioStream,
      hasScreenShareStream,
      hasScreenShareAudioStream
    } = useVoiceRefs(userId);

    const {
      getConsumerCodec,
      isStreamUnplayable,
      isStreamPaused,
      leagueFollowActive,
      sourceLoss,
      actOnSourceLoss,
      disableLeagueFollow
    } = useVoice();
    const isUnplayable =
      !isOwnUser && isStreamUnplayable(userId, StreamKind.SCREEN);
    const { isHovered, onMouseEnter, onMouseLeave } = useIsHovered();

    useStreamVisibility(
      screenShareRef,
      userId,
      StreamKind.SCREEN,
      hasScreenShareStream && !isOwnUser
    );

    const { isSimulcastScreenConsumer, qualityLabel } = useStreamQualityData(
      userId,
      StreamKind.SCREEN
    );

    const fullscreenElement = useFullscreenPortalContainer();

    if (
      user &&
      isOwnUser &&
      (nativeScreenShare || sourceLoss) &&
      !hasScreenShareStream
    ) {
      return (
        <div
          className={cn(
            'relative flex size-full flex-col items-center justify-center gap-2 rounded bg-black text-white',
            className
          )}
        >
          <Monitor className="size-6" />
          <p role="status">{t('loadingStreamPreview')}</p>
          {sourceLoss && (
            <SourceLossOverlay state={sourceLoss} act={actOnSourceLoss} />
          )}
        </div>
      );
    }
    if (!user || (!hasScreenShareStream && !isUnplayable)) return null;

    const card = (
      <div
        className={cn(
          'relative bg-black group/screen-share-card',
          'flex items-center justify-center',
          'size-full',
          'rounded overflow-hidden border border-border',
          className
        )}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
      >
        <CardTheme />
        {isOwnUser && sourceLoss && (
          <SourceLossOverlay state={sourceLoss} act={actOnSourceLoss} />
        )}

        <StreamPresentation
          videoRef={screenShareRef}
          prefs={isOwnUser ? defaultPresentation : presentation}
          contentSize={isOwnUser ? undefined : contentSize}
          onCropActive={setCropActive}
          processingEnabled={
            !isOwnUser &&
            hasScreenShareStream &&
            !isUnplayable &&
            !isStreamPaused(userId, StreamKind.SCREEN)
          }
          onFallback={setPresentationFallback}
          zoom={1}
          position={{ x: 0, y: 0 }}
          isDragging={false}
        />

        {!isOwnUser && (
          <PausedStreamOverlay
            streamId={userId}
            kind={StreamKind.SCREEN}
            graceSeconds={graceSeconds}
          />
        )}

        {isUnplayable && <UnplayableStreamOverlay title={user.name} />}

        <StreamAudio
          audioRef={screenShareAudioRef}
          stream={screenShareAudioStream}
          volumeKey={volumeKey}
          mutedForPreview={highlightEditing}
        />

        <div
          data-voice-overlay
          data-voice-controls
          className={cn(
            isCompact && 'hidden!',
            'absolute top-0 right-0 z-10 max-w-full justify-end',
            density.inset,
            'hidden group-hover/screen-share-card:flex group-focus-within/screen-share-card:flex pointer-coarse:flex',
            'has-[[data-state=open]]:flex'
          )}
        >
          <div
            className={cn(
              'flex max-w-full min-w-0 flex-col overflow-hidden rounded bg-black/70',
              !isCompact &&
                !isOwnUser &&
                hasScreenShareAudioStream &&
                'min-w-[min(9rem,100%)]'
            )}
          >
            <div
              className={cn(
                cardControlsClass(isCompact),
                'h-auto min-h-6 w-full flex-wrap justify-center bg-transparent'
              )}
            >
              <div className={isCompact ? 'hidden' : 'contents'}>
                {isOwnUser && leagueFollowActive && (
                  <IconButton
                    icon={Lock}
                    onClick={disableLeagueFollow}
                    title="Stop following League and keep current window"
                    size={density.icon}
                    className={cardControlClass()}
                  />
                )}
                {!isOwnUser && (
                  <PauseButton
                    streamId={userId}
                    kind={StreamKind.SCREEN}
                    size={density.icon}
                    className={cardControlClass()}
                  />
                )}
                {!isOwnUser && webRtcSimulcastEnabled && (
                  <QualityButton
                    streamId={userId}
                    kind={StreamKind.SCREEN}
                    disabled={!isSimulcastScreenConsumer}
                    size={density.icon}
                    className={cardControlClass()}
                    portalContainer={fullscreenElement}
                  />
                )}
                {!isOwnUser && hasScreenShareStream && !isUnplayable && (
                  <PresentationButton
                    prefs={presentation}
                    update={updatePresentation}
                    fallback={presentationFallback}
                    cropActive={cropActive}
                    sourceGeometryKnown={!!contentSize}
                    size={density.icon}
                    className={cardControlClass()}
                  />
                )}
                {!isOwnUser && hasScreenShareStream && !isUnplayable && (
                  <HighlightButton
                    videoRef={screenShareRef}
                    streamerId={userId}
                    stream={screenShareStream}
                    audio={screenShareAudioStream}
                    onEditingChange={setHighlightEditing}
                    enabled={
                      !soundMuted && !isStreamPaused(userId, StreamKind.SCREEN)
                    }
                    size={density.icon}
                    className={cardControlClass()}
                  />
                )}
                <PictureInPictureButton
                  videoRef={screenShareRef}
                  size={density.icon}
                  className={cardControlClass()}
                />
              </div>
            </div>
            {!isCompact && !isOwnUser && hasScreenShareAudioStream && (
              <StreamVolumeSlider volumeKey={volumeKey} size={density.icon} />
            )}
          </div>
        </div>

        <div
          data-voice-overlay
          className={cn(
            isCompact && 'hidden!',
            'absolute bottom-0 left-0 right-0',
            density.inset,
            'hidden group-hover/screen-share-card:flex pointer-coarse:flex'
          )}
        >
          <div className={cardBadgeClass(isCompact)}>
            <Monitor className="text-white shrink-0 size-3" />
            <p className={cn('leading-none truncate', density.label)}>
              {user.name}'s screen
              {isHovered && isOwnUser && (
                <OwnScreenShareInfo
                  videoRef={screenShareRef}
                  isNativePreview={!!nativeScreenShare}
                  qualityLabel={qualityLabel}
                />
              )}
              {isHovered && !isOwnUser && (
                <StreamInfo
                  videoRef={screenShareRef}
                  mimeType={getConsumerCodec(userId, StreamKind.SCREEN)}
                  qualityLabel={qualityLabel}
                />
              )}
            </p>
          </div>
        </div>
      </div>
    );

    if (isOwnUser) return card;

    return (
      <StreamContextMenu
        type="screen"
        userId={userId}
        name={user.name}
        disabled={!hasScreenShareAudioStream}
        asChild
      >
        {card}
      </StreamContextMenu>
    );
  }
);

ScreenShareCard.displayName = 'ScreenShareCard';

export { ScreenShareCard };
