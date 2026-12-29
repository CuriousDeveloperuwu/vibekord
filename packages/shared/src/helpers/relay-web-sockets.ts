const OPEN = 1;
const ABNORMAL_CLOSE = 1011;

// a sender is paused above the first and continues below the second, so a slow
// receiver costs at most this plus one message
const PAUSE_ABOVE_BYTES = 1024 * 1024;
const RESUME_BELOW_BYTES = 256 * 1024;

const PING_INTERVAL_MS = 30_000;
const MAX_PAUSED_PINGS = 10;

/** the part of a `ws` socket the relay needs, on the server and in the desktop app */
export type TRelaySocket = {
  readonly readyState: number;
  readonly bufferedAmount: number;
  readonly isPaused: boolean;
  send: (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data: any,
    options: { binary: boolean },
    callback: () => void
  ) => void;
  ping: () => void;
  pause: () => void;
  resume: () => void;
  close: (code?: number, reason?: string) => void;
  terminate: () => void;
  on: {
    (
      event: 'message',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      listener: (data: any, isBinary: boolean) => void
    ): unknown;
    (
      event: 'close',
      listener: (code: number, reason: { toString: () => string }) => void
    ): unknown;
    (event: 'pong', listener: () => void): unknown;
  };
};

const isSendableCloseCode = (code: number) =>
  (code >= 3_000 && code <= 4_999) ||
  (code >= 1_000 && code <= 1_014 && ![1_004, 1_005, 1_006].includes(code));

const passClose = (socket: TRelaySocket, code: number, reason: string) => {
  // a paused socket would never read the answer to the close
  if (socket.isPaused) socket.resume();

  if (code === 1_005) {
    socket.close();

    return;
  }

  // the rest only ever describes a lost connection and cannot be sent
  if (!isSendableCloseCode(code)) {
    socket.close(ABNORMAL_CLOSE, 'Connection lost');

    return;
  }

  socket.close(code, reason);
};

/** takes the size of a message and returns how long the next one has to wait */
type TThrottle = (bytes: number) => number;

const forward = (
  from: TRelaySocket,
  to: TRelaySocket,
  throttle: TThrottle | undefined
) => {
  let waitUntil = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const resume = () => {
    if (timer || !from.isPaused) return;
    if (to.bufferedAmount <= RESUME_BELOW_BYTES) from.resume();
  };

  const wait = () => {
    timer = setTimeout(
      () => {
        timer = undefined;

        if (Date.now() < waitUntil) wait();
        else resume();
      },
      Math.max(waitUntil - Date.now(), 0)
    );
  };

  from.on('message', (data, isBinary) => {
    if (to.readyState !== OPEN) return;

    to.send(data, { binary: isBinary }, resume);

    if (to.bufferedAmount > PAUSE_ABOVE_BYTES) from.pause();

    const delayMs = throttle?.(data.length) ?? 0;

    if (delayMs <= 0) return;

    // what was read already still arrives while paused, and makes the wait longer
    waitUntil = Date.now() + delayMs;
    from.pause();

    if (!timer) wait();
  });

  from.on('close', (code, reason) => passClose(to, code, reason.toString()));
};

/** forwards messages, close codes and backpressure between two open sockets */
export const relayWebSockets = (
  a: TRelaySocket,
  b: TRelaySocket,
  throttle?: TThrottle
) => {
  forward(a, b, throttle);
  forward(b, a, throttle);
};

/** ends a connection whose other side is gone without having closed it */
export const keepWebSocketAlive = (
  socket: TRelaySocket,
  intervalMs = PING_INTERVAL_MS
) => {
  let answered = true;
  let pausedPings = 0;

  const timer = setInterval(() => {
    // a paused socket cannot read a pong, the receiver it waits for may just be slow
    pausedPings = socket.isPaused ? pausedPings + 1 : 0;

    const isDead = socket.isPaused ? pausedPings > MAX_PAUSED_PINGS : !answered;

    if (isDead) {
      socket.terminate();

      return;
    }

    answered = socket.isPaused;

    if (socket.readyState === OPEN) socket.ping();
  }, intervalMs);

  // a throttled socket is paused most of the time, but what it delivers proves it is there
  const markAlive = () => {
    answered = true;
    pausedPings = 0;
  };

  socket.on('pong', markAlive);
  socket.on('message', markAlive);
  socket.on('close', () => clearInterval(timer));
};
