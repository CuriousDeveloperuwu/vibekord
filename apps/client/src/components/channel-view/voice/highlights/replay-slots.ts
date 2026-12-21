export const HIGHLIGHT_WARNING_THRESHOLD = 5;

export const createReplaySlots = () => {
  const active = new Set<symbol>();
  return {
    get count() {
      return active.size;
    },
    acquire(onWarning?: () => void) {
      const slot = Symbol('replay');
      active.add(slot);
      if (active.size === HIGHLIGHT_WARNING_THRESHOLD) onWarning?.();
      return () => {
        active.delete(slot);
      };
    }
  };
};
