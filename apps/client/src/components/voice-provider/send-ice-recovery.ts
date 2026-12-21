type TOptions = {
  current: () => boolean;
  restart: () => Promise<void>;
  close: () => void;
  log: (attempt: number) => void;
};
export const createSendIceRecovery = ({
  current,
  restart,
  close,
  log
}: TOptions) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let state = 'new';
  let attempts = 0;
  let running = false;
  let stopped = false;
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const dispose = () => {
    stopped = true;
    clear();
    clearTimeout(timeout);
  };
  const fail = () => {
    dispose();
    if (current()) close();
  };
  const schedule = (delay: number) => {
    if (
      stopped ||
      running ||
      timer ||
      !current() ||
      (state !== 'failed' &&
        state !== 'disconnected' &&
        !(attempts > 0 && state === 'connecting'))
    )
      return;
    timer = setTimeout(async () => {
      timer = undefined;
      if (stopped || !current() || state === 'connected') return;
      if (attempts >= 3) {
        fail();
        return;
      }
      running = true;
      log(++attempts);
      // A hung RPC is not permission to start overlapping ICE restarts.
      timeout = setTimeout(() => {
        if (state !== 'connected') fail();
        else dispose();
      }, 10000);
      try {
        await restart();
      } catch {
        /* retry while still disconnected */
      } finally {
        clearTimeout(timeout);
        running = false;
        schedule(5000);
      }
    }, delay);
  };
  return {
    dispose,
    update(next: string) {
      state = next;
      if (next === 'closed') dispose();
      else if (next === 'connected') {
        clear();
        attempts = 0;
      } else schedule(1500);
    }
  };
};
