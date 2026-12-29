import { randomInt } from 'node:crypto';
import { connect } from 'node:net';

// below the range systems hand out for outgoing connections, so a remembered port
// is rarely taken by accident
const FIRST_FREE_PORT = 20_000;
const LAST_FREE_PORT = 32_000;
const MAX_ATTEMPTS = 50;
const PROBE_TIMEOUT_MS = 300;

type TPortRequest<T> = {
  /** the port this tunnel had before */
  remembered?: number;
  preferred?: number;
  /** ports remembered for other tunnels */
  reserved: ReadonlySet<number>;
  /** resolves with nothing when the port is taken */
  listen: (port: number) => Promise<T | undefined>;
  pickPort?: () => number;
};

const pickFreePort = () => randomInt(FIRST_FREE_PORT, LAST_FREE_PORT);

const choosePort = async <T>({
  remembered,
  preferred,
  reserved,
  listen,
  pickPort = pickFreePort
}: TPortRequest<T>) => {
  const wanted = remembered ?? preferred;

  if (wanted !== undefined && !reserved.has(wanted)) {
    const listener = await listen(wanted);

    if (listener) return { listener, port: wanted };
  }

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const port = pickPort();

    if (port === wanted || reserved.has(port)) continue;

    const listener = await listen(port);

    if (listener) return { listener, port };
  }

  throw new Error('No free local port was found');
};

// windows and macos let a second program listen on 127.0.0.1 while another one has the
// port on every address, which would take that program's connections away
const isPortAnswering = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ port, host: '127.0.0.1' });
    const finish = (isAnswering: boolean) => {
      socket.destroy();
      resolve(isAnswering);
    };

    socket.setTimeout(PROBE_TIMEOUT_MS, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });

export { choosePort, isPortAnswering };
