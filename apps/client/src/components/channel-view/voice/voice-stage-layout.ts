type TVoiceStageCard = {
  id: string;
  hasVideo: boolean;
  paused: boolean;
  graceSeconds?: number;
};

const getVisibleVoiceCards = <T extends TVoiceStageCard>(
  cards: T[],
  hideNonVideoParticipants: boolean,
  hidePausedStreams: boolean
) => {
  const hasVideo = cards.some((card) => card.hasVideo);
  const eligible =
    hideNonVideoParticipants && hasVideo
      ? cards.filter((card) => card.hasVideo)
      : cards;
  const visibleCards = hidePausedStreams
    ? eligible.filter(
        (card) => !card.hasVideo || !card.paused || (card.graceSeconds ?? 0) > 0
      )
    : eligible;

  return {
    visibleCards,
    hiddenPausedCount: eligible.length - visibleCards.length
  };
};

const getVisiblePinnedCardId = (
  cards: TVoiceStageCard[],
  pinnedId: string | undefined,
  gridFullscreen: boolean
): string | undefined => {
  if (gridFullscreen || !cards.some((card) => card.id === pinnedId)) {
    return undefined;
  }

  return pinnedId;
};

export { getVisiblePinnedCardId, getVisibleVoiceCards };
