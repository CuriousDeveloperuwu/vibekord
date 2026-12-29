import { relayWebSockets } from '@sharkord/shared';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';

/** stands in for the server: pairs two apps by the ticket and records what passes */
const startRelay = async () => {
  const server = new WebSocketServer({
    port: 0,
    host: '127.0.0.1',
    perMessageDeflate: false
  });
  const waiting = new Map<string, WebSocket>();
  const passed: Buffer[] = [];
  let change = (message: Buffer) => message;

  server.on('connection', (ws, req) => {
    const ticket = req.headers.authorization?.slice('Bearer '.length) ?? '';
    const other = waiting.get(ticket);

    ws.on('error', () => {});

    if (!other) {
      waiting.set(ticket, ws);

      return;
    }

    waiting.delete(ticket);

    for (const socket of [ws, other]) {
      const emit = socket.emit.bind(socket);

      // changes messages before the relay sees them
      socket.emit = ((event: string, ...args: unknown[]) => {
        if (event === 'message' && Buffer.isBuffer(args[0])) {
          args[0] = change(args[0]);
          passed.push(args[0] as Buffer);
        }

        return emit(event, ...args);
      }) as typeof socket.emit;
    }

    relayWebSockets(ws, other);
    ws.send('ready');
    other.send('ready');
  });

  await new Promise((resolve) => server.once('listening', resolve));

  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    passed,
    setChange: (next: typeof change) => {
      change = next;
    },
    dropAll: () => {
      for (const client of server.clients) client.terminate();
    },
    close: () => {
      for (const client of server.clients) client.terminate();

      server.close();
    }
  };
};

const waitFor = async (condition: () => boolean, timeoutMs = 10_000) => {
  const deadline = Date.now() + timeoutMs;

  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');

    await Bun.sleep(5);
  }
};

export { startRelay, waitFor };
