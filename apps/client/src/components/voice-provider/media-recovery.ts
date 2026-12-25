// Rebuilding is repeated until the session ends, since a network can stay
// away for minutes. Later attempts are spaced out to spare the server.
const REBUILD_DELAYS_MS = [0, 2000, 5000, 10_000, 15_000];
const CONSUME_RETRY_DELAYS_MS = [0, 1000, 2000, 5000, 10_000, 30_000];
// ICE usually returns by itself within a few seconds.
const DISCONNECTED_GRACE_MS = 6000;

const createRetryGate = (
  delays: readonly number[],
  now: () => number = () => performance.now()
) => {
  let attempts = 0;
  let nextAt = -Infinity;

  return {
    // reserves the attempt when it is due
    take: () => {
      if (now() < nextAt) return false;
      attempts++;
      nextAt = now() + (delays[Math.min(attempts, delays.length - 1)] ?? 0);
      return true;
    },
    reset: () => {
      attempts = 0;
      nextAt = -Infinity;
    }
  };
};

type TWatchedTransport = { closed: boolean; connectionState: string };

const createTransportWatch = (now: () => number = () => performance.now()) => {
  let watched: TWatchedTransport | undefined;
  let disconnectedAt: number | undefined;

  return {
    needsRebuild: (transport: TWatchedTransport | undefined) => {
      if (transport !== watched) {
        watched = transport;
        disconnectedAt = undefined;
      }
      if (!transport || transport.closed) return true;
      if (transport.connectionState === 'failed') return true;
      if (transport.connectionState !== 'disconnected') {
        disconnectedAt = undefined;
        return false;
      }
      disconnectedAt ??= now();
      return now() - disconnectedAt >= DISCONNECTED_GRACE_MS;
    }
  };
};

// A transport stays 'new' until it carries its first track.
const isTransportHealthy = (transport: TWatchedTransport | undefined) =>
  !!transport &&
  !transport.closed &&
  (transport.connectionState === 'connected' ||
    transport.connectionState === 'new');

const withTimeout = async <T>(operation: Promise<T>, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Operation timed out')), ms);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
};

export {
  CONSUME_RETRY_DELAYS_MS,
  DISCONNECTED_GRACE_MS,
  REBUILD_DELAYS_MS,
  createRetryGate,
  createTransportWatch,
  isTransportHealthy,
  withTimeout
};
