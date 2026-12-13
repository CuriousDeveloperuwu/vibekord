// A slow getStats() must not enqueue more work on every timer tick. Retiring a
// poll lets a new session proceed even if the old browser promise never settles.
const createStatsPollGate = () => {
  let active: symbol | undefined;

  const begin = () => {
    if (active !== undefined) return;

    const ticket = Symbol();
    active = ticket;

    const isCurrent = () => active === ticket;
    const finish = () => {
      if (isCurrent()) active = undefined;
    };

    return { isCurrent, finish };
  };

  const invalidate = () => {
    active = undefined;
  };

  return { begin, invalidate };
};

export { createStatsPollGate };
