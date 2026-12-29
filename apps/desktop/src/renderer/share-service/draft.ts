import {
  isSameSharedServicePort,
  type TSharedServicePort
} from '@sharkord/shared';
import type { TSavedService, TServiceCandidate } from '../../shared/types';

type TPortOption = TSharedServicePort & { isShared: boolean };

/** what the form starts with */
type TDraft = {
  savedId?: string;
  name: string;
  game?: string;
  process?: string;
  options: TPortOption[];
  allowedUserIds: number[] | null;
  isDirectAllowed?: boolean;
};

const EMPTY_DRAFT: TDraft = { name: '', options: [], allowedUserIds: null };

const getCandidateDraft = ({
  name,
  game,
  process,
  ports
}: TServiceCandidate): TDraft => ({
  name,
  game,
  process: process || undefined,
  options: ports.map(({ protocol, port, isSuggested }) => ({
    protocol,
    port,
    isShared: isSuggested
  })),
  allowedUserIds: null
});

const getSavedDraft = (
  {
    id,
    name,
    game,
    process,
    ports,
    allowedUserIds,
    isDirectAllowed
  }: TSavedService,
  userIds: number[],
  candidate?: TServiceCandidate
): TDraft => {
  const isSaved = (port: TSharedServicePort) =>
    ports.some((entry) => isSameSharedServicePort(entry, port));
  const saved = ports.map((port) => ({ ...port, isShared: true }));
  // its usual ports are closed, so only those that are open now are offered
  const open = candidate?.ports.map(({ protocol, port, isSuggested }) => ({
    protocol,
    port,
    isShared: isSuggested || isSaved({ protocol, port })
  }));

  return {
    savedId: id,
    name,
    // it can have been saved before its game was recognized
    game: game ?? candidate?.game,
    process,
    options: open ?? saved,
    isDirectAllowed,
    allowedUserIds:
      allowedUserIds?.filter((userId) => userIds.includes(userId)) ?? null
  };
};

export { EMPTY_DRAFT, getCandidateDraft, getSavedDraft };
export type { TDraft, TPortOption };
