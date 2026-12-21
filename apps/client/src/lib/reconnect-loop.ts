const RECONNECT_DELAYS_MS = [2_000, 8_000, 12_000, 16_000, 22_000];
const RECONNECT_TIMEOUT_MS = 10_000;

type TAttemptResult = 'connected' | 'interaction' | 'retry' | 'terminal';
type TReconnectOutcome = Exclude<TAttemptResult, 'retry'> | 'exhausted';

type TOptions = {
  attempt: (isCurrent: () => boolean) => Promise<TAttemptResult>;
  onTimeout: () => TAttemptResult;
  onScheduled: (attempt: number, total: number, delay: number) => void;
  onStarted: (attempt: number, total: number) => void;
  onSettled: (outcome: TReconnectOutcome) => void;
};

// The WebSocket close callback and the rejected handshake can report the same
// failure independently. One loop owns the wait, handshake and deadline.
const createReconnectLoop = (
  options: TOptions,
  delays = RECONNECT_DELAYS_MS,
  timeoutMs = RECONNECT_TIMEOUT_MS
) => {
  let active = false;
  let generation = 0;
  let attemptNumber = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let cancelDeadline: (() => void) | undefined;

  const cancel = () => {
    generation++;
    active = false;
    attemptNumber = 0;
    clearTimeout(timer);
    clearTimeout(deadline);
    timer = deadline = undefined;
    cancelDeadline?.();
    cancelDeadline = undefined;
  };

  const settle = (outcome: TReconnectOutcome) => {
    cancel();
    options.onSettled(outcome);
  };

  const schedule = (run: number) => {
    const isCurrent = () => active && generation === run;
    if (!isCurrent()) return;
    const delay = delays[attemptNumber];
    if (delay === undefined) {
      settle('exhausted');
      return;
    }

    const number = ++attemptNumber;
    options.onScheduled(number, delays.length, delay);
    timer = setTimeout(async () => {
      timer = undefined;
      if (!isCurrent()) return;
      options.onStarted(number, delays.length);
      let accepting = true;
      const isAttemptCurrent = () => isCurrent() && accepting;

      const timeout = new Promise<TAttemptResult>((resolve) => {
        cancelDeadline = () => resolve('retry');
        deadline = setTimeout(() => {
          if (!isAttemptCurrent()) return resolve('retry');
          accepting = false;
          try {
            resolve(options.onTimeout());
          } catch {
            resolve('retry');
          }
        }, timeoutMs);
      });

      let result: TAttemptResult;
      try {
        result = await Promise.race([
          options.attempt(isAttemptCurrent),
          timeout
        ]);
      } catch {
        result = 'retry';
      }

      accepting = false;
      // An aborted or superseded attempt must not mutate a newer loop.
      if (!isCurrent()) return;
      clearTimeout(deadline);
      deadline = undefined;
      cancelDeadline = undefined;

      if (result === 'retry') schedule(run);
      else settle(result);
    }, delay);
  };

  return {
    get active() {
      return active;
    },
    start() {
      if (active) return false;
      active = true;
      schedule(++generation);
      return true;
    },
    cancel
  };
};

export { RECONNECT_DELAYS_MS, createReconnectLoop };
export type { TAttemptResult };
