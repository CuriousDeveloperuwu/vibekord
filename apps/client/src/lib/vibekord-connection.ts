import { getDesktopApi } from '@/helpers/desktop-api';
import {
  confirmVibekord,
  hasVibekordCapability,
  negotiateVibekord,
  type TVibekordCapability,
  type TVibekordNegotiation
} from '@sharkord/shared';
import { useSyncExternalStore } from 'react';
import { createRequestGeneration } from './request-generation';

type TPending = {
  generation: number;
  hash: string;
  offer: TVibekordNegotiation | null;
};
const connectionGeneration = createRequestGeneration();

export const captureConnectionGuard = connectionGeneration.capture;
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
  const generation = connectionGeneration.advance();
  pending = null;
  publish(null);
  return generation;
};

export const rememberVibekordOffer = (
  attempt: number,
  hash: string,
  offer: unknown
) => {
  if (connectionGeneration.isCurrent(attempt))
    pending = { generation: attempt, hash, offer: negotiateVibekord(offer) };
};

export const getVibekordJoinAttempt = (hash: string) =>
  pending?.hash === hash ? pending : null;

export const finishVibekordJoin = (
  attempt: TPending | null,
  reply: unknown
) => {
  if (
    !attempt ||
    attempt !== pending ||
    !connectionGeneration.isCurrent(attempt.generation)
  )
    return;
  pending = null;
  publish(confirmVibekord(attempt.offer, reply));
};

export const useVibekordConnection = () =>
  useSyncExternalStore(subscribe, snapshot, snapshot);
export const supportsVibekord = (capability: TVibekordCapability) =>
  hasVibekordCapability(negotiated, capability);
