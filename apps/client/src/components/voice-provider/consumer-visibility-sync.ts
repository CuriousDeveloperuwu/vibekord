import { sleep } from '@/helpers/sleep';
import type { TPausableStreamKind } from '@sharkord/shared';

const MAX_FAILURES = 5;
const RETRY_DELAY_MS = 500;

type TConsumerVisibilitySyncOptions = {
  isHidden: (remoteId: number, kind: TPausableStreamKind) => boolean;
  // false while there is no consumer, or the viewer paused it
  isActive: (remoteId: number, kind: TPausableStreamKind) => boolean;
  send: (
    remoteId: number,
    kind: TPausableStreamKind,
    hidden: boolean
  ) => Promise<void>;
  onError: (error: unknown) => void;
  wait?: (ms: number) => Promise<unknown>;
};

// Tells the server whether anybody looks at a stream until it knows the latest state. A
// single lost change would leave a visible stream paused, which looks like a frozen one.
const createConsumerVisibilitySync = ({
  isHidden,
  isActive,
  send,
  onError,
  wait = sleep
}: TConsumerVisibilitySyncOptions) => {
  const running = new Set<string>();

  return async (remoteId: number, kind: TPausableStreamKind) => {
    const key = `${remoteId}-${kind}`;

    // the running one sends the latest state once its request is done
    if (running.has(key)) return;

    running.add(key);

    let failures = 0;

    try {
      while (failures < MAX_FAILURES && isActive(remoteId, kind)) {
        const hidden = isHidden(remoteId, kind);

        try {
          await send(remoteId, kind, hidden);

          if (isHidden(remoteId, kind) === hidden) return;
        } catch (error) {
          failures++;
          onError(error);
          await wait(RETRY_DELAY_MS * failures);
        }
      }
    } finally {
      running.delete(key);
    }
  };
};

export { createConsumerVisibilitySync };
