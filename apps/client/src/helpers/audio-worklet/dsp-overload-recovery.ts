const RETRY_DELAY_MS = [30_000, 120_000] as const;

export const createDspOverloadRecovery = () => {
  let retryAt: number | undefined;
  let attempts = 0;
  let overloaded = false;

  return {
    isOverloaded: () => overloaded,
    recordOverload: (now: number) => {
      overloaded = true;
      const delay = RETRY_DELAY_MS[attempts];
      retryAt = delay === undefined ? undefined : now + delay;
    },
    retryWhenDue: (now: number) => {
      if (retryAt === undefined || now < retryAt) return false;
      retryAt = undefined;
      overloaded = false;
      attempts++;
      return true;
    },
    reset: () => {
      overloaded = false;
      retryAt = undefined;
      attempts = 0;
    }
  };
};
