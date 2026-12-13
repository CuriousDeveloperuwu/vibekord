import { getDesktopApi } from '@/helpers/desktop-api';
import {
  confirmVibekord,
  hasVibekordCapability,
  negotiateVibekord,
  type TVibekordCapability,
  type TVibekordNegotiation
} from '@sharkord/shared';
import { useSyncExternalStore } from 'react';

type TPending = {
  generation: number;
  hash: string;
  offer: TVibekordNegotiation | null;
};
let generation = 0;
let pending: TPending | null = null;
let negotiated: TVibekordNegotiation | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => negotiated;
const publish = (next: TVibekordNegotiation | null) => {
  negotiated = next;
  getDesktopApi()?.setVibekordHandshake?.(next !== null);
  listeners.forEach((listener) => listener());
};

export const resetVibekordConnection = () => {
  generation += 1;
  pending = null;
  publish(null);
  return generation;
};

export const rememberVibekordOffer = (
  attempt: number,
  hash: string,
  offer: unknown
) => {
  if (generation === attempt)
    pending = { generation: attempt, hash, offer: negotiateVibekord(offer) };
};

export const getVibekordJoinAttempt = (hash: string) =>
  pending?.hash === hash ? pending : null;

export const finishVibekordJoin = (
  attempt: TPending | null,
  reply: unknown
) => {
  if (!attempt || attempt !== pending || attempt.generation !== generation)
    return;
  pending = null;
  publish(confirmVibekord(attempt.offer, reply));
};

export const useVibekordConnection = () =>
  useSyncExternalStore(subscribe, snapshot, snapshot);
export const supportsVibekord = (capability: TVibekordCapability) =>
  hasVibekordCapability(negotiated, capability);
