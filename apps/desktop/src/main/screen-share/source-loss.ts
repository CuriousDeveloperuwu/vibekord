import type { TSourceLossState } from '@sharkord/shared';

export const SOURCE_LOSS_GRACE_MS = 10_000;

export const createSourceLoss = (expire: () => void) => {
  let state: TSourceLossState | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
    state = null;
  };
  const arm = (leagueWaiting: boolean, requiresReselect = false) => {
    clearTimeout(timer);
    state = {
      deadline: Date.now() + SOURCE_LOSS_GRACE_MS,
      leagueWaiting,
      requiresReselect
    };
    timer = setTimeout(() => {
      if (leagueWaiting) arm(false, state?.requiresReselect);
      else {
        clear();
        expire();
      }
    }, SOURCE_LOSS_GRACE_MS);
    timer.unref();
  };
  return {
    lost(league: boolean, requiresReselect = false) {
      if (!state) {
        arm(league, requiresReselect);
      } else if (requiresReselect && !state.requiresReselect) {
        state = { ...state, requiresReselect };
      }
    },
    get: () => state,
    wait() {
      if (!state || state.leagueWaiting) return false;
      arm(false, state.requiresReselect);
      return true;
    },
    clear
  };
};
