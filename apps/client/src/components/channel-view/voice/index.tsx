import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { useVoiceUsersByChannelId } from '@/features/server/hooks';
import { useOwnUserId } from '@/features/server/users/hooks';
import {
  useHideNonVideoParticipants,
  useHideOwnScreenShare,
  useHidePausedStreams,
  useVoice,
  useVoiceChannelExternalStreamsList
} from '@/features/server/voice/hooks';
import { StreamKind } from '@sharkord/shared';
import { memo, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ControlsBar } from './controls-bar';
import { ExternalStreamCard } from './external-stream-card';
import './fullscreen-overlay.css';
import { useFullscreen } from './hooks/use-fullscreen';
import { usePinCardController } from './hooks/use-pin-card-controller';
import { ScreenShareCard } from './screen-share-card';
import { VoiceGrid } from './voice-grid';
import {
  getVisiblePinnedCardId,
  getVisibleVoiceCards
} from './voice-stage-layout';
import { VoiceUserCard } from './voice-user-card';

type TChannelProps = {
  channelId: number;
};

type TVoiceUser = ReturnType<typeof useVoiceUsersByChannelId>[number];
type TExternalStream = ReturnType<
  typeof useVoiceChannelExternalStreamsList
>[number];
type TStageCard = {
  id: string;
  hasVideo: boolean;
  paused: boolean;
} & (
  | { type: 'user' | 'screen'; user: TVoiceUser }
  | { type: 'external'; stream: TExternalStream }
);

const VoiceChannel = memo(({ channelId }: TChannelProps) => {
  const { t } = useTranslation('common');
  const voiceUsers = useVoiceUsersByChannelId(channelId);
  const externalStreams = useVoiceChannelExternalStreamsList(channelId);
  const { pinnedCard, pinCard, unpinCard } = usePinCardController();
  const hideNonVideoParticipants = useHideNonVideoParticipants();
  const hideOwnScreenShare = useHideOwnScreenShare();
  const ownUserId = useOwnUserId();
  const currentVoiceChannelId = useCurrentVoiceChannelId();
  const { isStreamPaused } = useVoice();
  const stageRef = useRef<HTMLDivElement>(null);
  const {
    isFullscreen,
    isInFullscreenStack: isGridFullscreen,
    isOverlayVisible,
    toggleFullscreen
  } = useFullscreen(stageRef);
  const hidePausedStreams = useHidePausedStreams();

  const { visibleCards, hiddenPausedCount } = useMemo(() => {
    const candidates: TStageCard[] = [];
    const isOwnChannel = currentVoiceChannelId === channelId;

    for (const user of voiceUsers) {
      const remote = isOwnChannel && user.id !== ownUserId;
      candidates.push({
        id: `user-${user.id}`,
        type: 'user',
        user,
        hasVideo: user.state.webcamEnabled,
        paused: remote && isStreamPaused(user.id, StreamKind.VIDEO)
      });

      if (
        user.state.sharingScreen &&
        !(hideOwnScreenShare && user.id === ownUserId)
      ) {
        candidates.push({
          id: `screen-share-${user.id}`,
          type: 'screen',
          user,
          hasVideo: true,
          paused: remote && isStreamPaused(user.id, StreamKind.SCREEN)
        });
      }
    }

    for (const stream of externalStreams) {
      candidates.push({
        id: `external-stream-${stream.streamId}`,
        type: 'external',
        stream,
        hasVideo: !!stream.tracks.video,
        paused:
          isOwnChannel &&
          isStreamPaused(stream.streamId, StreamKind.EXTERNAL_VIDEO)
      });
    }

    return getVisibleVoiceCards(
      candidates,
      hideNonVideoParticipants,
      hidePausedStreams
    );
  }, [
    voiceUsers,
    externalStreams,
    channelId,
    currentVoiceChannelId,
    ownUserId,
    hideNonVideoParticipants,
    hideOwnScreenShare,
    hidePausedStreams,
    isStreamPaused
  ]);

  const visiblePinnedId = getVisiblePinnedCardId(
    visibleCards,
    pinnedCard?.id,
    isGridFullscreen
  );
  const cards = visibleCards.map((card) => {
    const pinProps = {
      cardId: card.id,
      isPinned: visiblePinnedId === card.id,
      isAnyCardPinned: visiblePinnedId !== undefined,
      onPin: pinCard,
      onUnpin: unpinCard,
      showPinControls: !isGridFullscreen
    };

    if (card.type === 'external') {
      return (
        <ExternalStreamCard
          key={card.id}
          streamId={card.stream.streamId}
          stream={card.stream}
          {...pinProps}
        />
      );
    }

    if (card.type === 'screen') {
      return (
        <ScreenShareCard key={card.id} userId={card.user.id} {...pinProps} />
      );
    }

    return (
      <VoiceUserCard
        key={card.id}
        channelId={channelId}
        userId={card.user.id}
        voiceUser={card.user}
        {...pinProps}
      />
    );
  });

  if (
    voiceUsers.length === 0 &&
    externalStreams.length === 0 &&
    !isGridFullscreen
  ) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-center">
          <p className="text-muted-foreground text-lg mb-2">
            No one in the voice channel
          </p>
          <p className="text-muted-foreground text-sm">
            Join the voice channel to start a meeting
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      data-grid-fullscreen={isGridFullscreen || undefined}
      data-grid-idle={(isFullscreen && !isOverlayVisible) || undefined}
      className="flex flex-col min-h-0 w-full flex-1 relative bg-background overflow-hidden group/voice-stage"
    >
      {cards.length > 0 ? (
        <VoiceGrid
          pinnedCardId={visiblePinnedId}
          className={isGridFullscreen ? 'flex-1 gap-0.5 p-0' : 'flex-1'}
        >
          {cards}
        </VoiceGrid>
      ) : (
        <div className="flex flex-1 min-h-0 items-center justify-center p-4 text-center text-sm text-muted-foreground">
          {t(
            hiddenPausedCount > 0
              ? 'allPausedStreamsHidden'
              : 'noVisibleVoiceTiles'
          )}
        </div>
      )}
      <ControlsBar
        channelId={channelId}
        isGridFullscreen={isGridFullscreen}
        onToggleGridFullscreen={toggleFullscreen}
        hiddenPausedCount={hiddenPausedCount}
      />
    </div>
  );
});

export { VoiceChannel };
