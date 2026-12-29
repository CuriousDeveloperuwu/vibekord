import type { TSharedService, TSharedServicesState } from '@sharkord/shared';

/**
 * What others started to share since the last call. The first one only learns what is
 * there, so nobody hears about old services after signing in.
 */
export const createServiceWatcher = () => {
  let known: Set<string> | undefined;

  return (state: TSharedServicesState | null): TSharedService[] => {
    const services = state?.services ?? [];
    const previous = known;

    known = state ? new Set(services.map(({ id }) => id)) : undefined;

    if (!previous) return [];

    return services.filter(({ id, isOwn }) => !isOwn && !previous.has(id));
  };
};
