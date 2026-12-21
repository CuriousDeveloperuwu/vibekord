export const MAX_ACTIVE_HIGHLIGHTS = 5;

export const createReplaySlots = () => {
  const active = new Set<symbol>();
  return {
    hasCapacity: () => active.size < MAX_ACTIVE_HIGHLIGHTS,
    acquire() {
      if (active.size >= MAX_ACTIVE_HIGHLIGHTS) return;
      const slot = Symbol('replay');
      active.add(slot);
      return () => {
        active.delete(slot);
      };
    }
  };
};
