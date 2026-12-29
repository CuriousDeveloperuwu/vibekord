import {
  isSameSharedServicePort,
  type TSharedServicePort
} from '@sharkord/shared';
import type { TSavedService, TServiceCandidate } from '../../shared/types';

type TSavedStatus =
  | { type: 'searching' | 'shared' | 'ready' | 'manual' | 'closed' }
  // it runs with other ports, which the person has to look at first
  | { type: 'changed'; candidate: TServiceCandidate };

const hasEveryPort = (
  open: TSharedServicePort[],
  ports: TSharedServicePort[]
) =>
  ports.every((port) =>
    open.some((entry) => isSameSharedServicePort(entry, port))
  );

const getSavedStatus = (
  { process, ports, game }: TSavedService,
  candidates: TServiceCandidate[] | undefined,
  sharedPorts: TSharedServicePort[]
): TSavedStatus => {
  if (hasEveryPort(sharedPorts, ports)) return { type: 'shared' };
  // added by hand, for example a container that this computer does not list
  if (!process) return { type: 'manual' };
  if (!candidates) return { type: 'searching' };

  const running = candidates.filter(
    (candidate) => candidate.process === process
  );

  if (running.some((candidate) => hasEveryPort(candidate.ports, ports))) {
    return { type: 'ready' };
  }

  // programs such as java run many things, so the same game goes first
  const candidate =
    running.find((entry) => game && entry.game === game) ?? running[0];

  return candidate ? { type: 'changed', candidate } : { type: 'closed' };
};

export { getSavedStatus };
export type { TSavedStatus };
