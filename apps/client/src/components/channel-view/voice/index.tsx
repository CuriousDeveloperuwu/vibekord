import { PluginSlotRenderer } from '@/components/plugin-slot-renderer';
import { VoiceGameResult } from '@/components/voice-minigames';
import { getScreenShareGraceSeconds } from '@/components/voice-provider/screen-share-grace';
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
import { cn } from '@/lib/utils';
import { PluginSlot, StreamKind } from '@sharkord/shared';
import { useBackGuard } from '@sharkord/ui';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ControlsBar } from './controls-bar';
import { ExternalStreamCard } from './external-stream-card';
import './fullscreen-overlay.css';
import { useFullscreen } from './hooks/use-fullscreen';
import {
  PinnedCardType,
  usePinCardController
} from './hooks/use-pin-card-controller';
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
  graceSeconds?: number;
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
  const { isStreamPaused, remoteUserStreams } = useVoice();
  const [graceNow, setGraceNow] = useState(() => performance.now());
  const stageRef = useRef<HTMLDivElement>(null);
  const {
    isFullscreen,
    isExpanded,
    isInFullscreenStack: isGridFullscreen,
    isOverlayVisible,
    toggleFullscreen
  } = useFullscreen(stageRef);
  const hidePausedStreams = useHidePausedStreams();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const tick = () => {
      const now = performance.now();
      setGraceNow(now);

      if (
        Object.values(remoteUserStreams).some(
          (streams) =>
            getScreenShareGraceSeconds(streams[StreamKind.SCREEN], now) > 0
        )
      ) {
        timer = setTimeout(tick, 100);
      }
    };

    tick();
    return () => clearTimeout(timer);
  }, [remoteUserStreams]);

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
          paused: remote && isStreamPaused(user.id, StreamKind.SCREEN),
          graceSeconds: remote
            ? getScreenShareGraceSeconds(
                remoteUserStreams[user.id]?.[StreamKind.SCREEN],
                graceNow
              )
            : 0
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
    isStreamPaused,
    remoteUserStreams,
    graceNow
  ]);

  useBackGuard(isExpanded, toggleFullscreen);

  const visiblePinnedId = getVisiblePinnedCardId(visibleCards, pinnedCard?.id);
  const toggleFocus = useCallback(
    (id: string) => {
      if (visiblePinnedId === id) {
        unpinCard();
        return;
      }
      const card = visibleCards.find((entry) => entry.id === id);
      if (!card) return;
      if (card.type === 'external') {
        pinCard({
          id,
          type: PinnedCardType.EXTERNAL_STREAM,
          userId: card.stream.streamId
        });
      } else {
        pinCard({
          id,
          type:
            card.type === 'screen'
              ? PinnedCardType.SCREEN_SHARE
              : PinnedCardType.USER,
          userId: card.user.id
        });
      }
    },
    [visiblePinnedId, visibleCards, pinCard, unpinCard]
  );
  const cards = visibleCards.map((card) => {
    const pinProps = {
      isPinned: visiblePinnedId === card.id,
      isAnyCardPinned: visiblePinnedId !== undefined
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
        <ScreenShareCard
          key={card.id}
          userId={card.user.id}
          graceSeconds={hidePausedStreams ? card.graceSeconds : undefined}
          {...pinProps}
        />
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

  const pluginProps = useMemo(() => ({ channelId }), [channelId]);
  const overlay = (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col items-center">
      <PluginSlotRenderer
        slotId={PluginSlot.VOICE_OVERLAY}
        props={pluginProps}
      />
    </div>
  );

  if (
    voiceUsers.length === 0 &&
    externalStreams.length === 0 &&
    !isGridFullscreen
  ) {
    return (
      <div className="relative flex-1 flex items-center justify-center">
        {overlay}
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
      className={cn(
        'flex flex-col min-h-0 w-full flex-1 bg-background overflow-hidden group/voice-stage phone-landscape:flex-row',
        isExpanded
          ? 'fixed inset-0 z-[45] pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]'
          : 'relative'
      )}
    >
      {overlay}
      <div className="relative isolate flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {cards.length > 0 ? (
          <VoiceGrid
            pinnedCardId={visiblePinnedId}
            onToggleFocus={toggleFocus}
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
        <VoiceGameResult channelId={channelId} />
      </div>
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
