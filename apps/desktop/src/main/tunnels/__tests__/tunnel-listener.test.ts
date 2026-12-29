import {
  PLUGIN_TUNNEL_PATH,
  PLUGIN_TUNNEL_PATH_HEADER,
  UploadHeaders
} from '@sharkord/shared';
import { afterEach, describe, expect, test } from 'bun:test';
import {
  createServer,
  request,
  type IncomingHttpHeaders,
  type Server
} from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { connect as connectTls } from 'node:tls';
import { WebSocket, WebSocketServer } from 'ws';
import { createTunnelListener, type TTunnelTicket } from '../tunnel-listener';

type TSeen = { url: string | undefined; headers: IncomingHttpHeaders };

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

const listenAnywhere = (server: Server, port = 0) =>
  new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const { port: chosen } = server.address() as AddressInfo;

      resolve(chosen);
    });
  });

const getFreePort = async () => {
  const server = createServer();
  const port = await listenAnywhere(server);

  await new Promise((resolve) => server.close(resolve));

  return port;
};

/** stands in for the vibekord server and echoes what it gets */
const startVibekord = async (port = 0) => {
  const seen: TSeen[] = [];
  const http = createServer();
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 16 * 1024 * 1024,
    handleProtocols: (protocols) => [...protocols].at(-1) ?? false
  });

  http.on('upgrade', (req, socket, head) => {
    seen.push({ url: req.url, headers: req.headers });

    if (req.headers.authorization === 'Bearer refused') {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');

      return;
    }

    sockets.handleUpgrade(req, socket, head, (ws) => {
      ws.on('message', (data, isBinary) => {
        if (!isBinary && String(data) === 'close me') {
          ws.close(4321, 'as asked');

          return;
        }

        ws.send(data, { binary: isBinary });
      });
    });
  });

  const chosen = await listenAnywhere(http, port);

  const stop = () => {
    for (const client of sockets.clients) client.terminate();

    http.close();
    http.closeAllConnections();
  };

  cleanups.push(stop);

  return { url: `http://127.0.0.1:${chosen}`, port: chosen, seen, stop };
};

const startListener = async (
  serverUrl: string,
  requestTicket: () => Promise<TTunnelTicket | null> = async () => ({
    ticket: 'ticket',
    token: 'token'
  })
) => {
  const port = await getFreePort();
  const listener = await createTunnelListener({
    port,
    serverUrl,
    requestTicket,
    onChange: () => {}
  });

  if (!listener) throw new Error('The port was taken');

  cleanups.push(listener.close);

  return { port, listener };
};

const openSocket = (
  port: number,
  path = '/',
  protocols: string[] = [],
  headers: Record<string, string> = {}
) =>
  new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, protocols, {
      headers
    });

    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });

const nextMessage = (ws: WebSocket) =>
  new Promise<{ data: Buffer; isBinary: boolean }>((resolve) => {
    ws.once('message', (data, isBinary) => {
      resolve({ data: Buffer.from(data as Buffer), isBinary });
    });
  });

const waitForClose = (ws: WebSocket) =>
  new Promise<{ code: number; reason: string }>((resolve) => {
    ws.once('close', (code, reason) => {
      resolve({ code, reason: String(reason) });
    });
  });

const getUpgradeStatus = (port: number, headers: Record<string, string> = {}) =>
  new Promise<number | undefined>((resolve, reject) => {
    const req = request({
      port,
      host: '127.0.0.1',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        ...headers
      }
    });

    req.on('response', (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end();
  });

const expectEcho = async (ws: WebSocket, text: string) => {
  const answer = nextMessage(ws);

  ws.send(text);

  const { data, isBinary } = await answer;

  expect(String(data)).toBe(text);
  expect(isBinary).toBe(false);
};

const canConnect = (port: number, host: string) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ port, host });

    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });

describe('tunnel listener', () => {
  test('passes text and large binary messages on', async () => {
    const { url } = await startVibekord();
    const { port, listener } = await startListener(url);
    const ws = await openSocket(port);

    await expectEcho(ws, 'hällo');

    const large = Buffer.alloc(10 * 1024 * 1024, 7);
    const answer = nextMessage(ws);

    ws.send(large);

    const { data, isBinary } = await answer;

    expect(isBinary).toBe(true);
    expect(data.equals(large)).toBe(true);
    expect(listener.getConnectionCount()).toBe(1);
  });

  test('sends path, query, protocols and access, none of it in the address', async () => {
    const { url, seen } = await startVibekord();
    const { port } = await startListener(url);
    const ws = await openSocket(port, '//other-host/a?b=c', ['one', 'two']);

    expect(ws.protocol).toBe('two');
    expect(seen).toHaveLength(1);

    const [{ url: path, headers }] = seen as [TSeen];

    expect(path).toBe(PLUGIN_TUNNEL_PATH);
    expect(headers[PLUGIN_TUNNEL_PATH_HEADER]).toBe('//other-host/a?b=c');
    expect(headers.authorization).toBe('Bearer ticket');
    expect(headers[UploadHeaders.TOKEN]).toBe('token');
  });

  test('passes close codes on', async () => {
    const { url } = await startVibekord();
    const { port } = await startListener(url);
    const ws = await openSocket(port);
    const closed = waitForClose(ws);

    ws.send('close me');

    expect(await closed).toEqual({ code: 4321, reason: 'as asked' });
  });

  test('serves several programs with a ticket each', async () => {
    const { url, seen } = await startVibekord();
    let tickets = 0;
    const { port, listener } = await startListener(url, async () => ({
      ticket: String(++tickets),
      token: 'token'
    }));
    const sockets = await Promise.all([
      openSocket(port),
      openSocket(port),
      openSocket(port)
    ]);

    await Promise.all(sockets.map((ws, index) => expectEcho(ws, `${index}`)));

    expect(listener.getConnectionCount()).toBe(3);

    const access = seen.map(({ headers }) => headers.authorization);

    expect(new Set(access).size).toBe(3);
  });

  test('refuses other hosts and web pages', async () => {
    const { url, seen } = await startVibekord();
    const { port } = await startListener(url);

    const refused: Record<string, string>[] = [
      { Host: `evil.example:${port}` },
      { Host: 'localhost' },
      { Host: `localhost:${port + 1}` },
      { Origin: 'https://evil.example' },
      { Origin: 'http://localhost.evil.example' },
      { Origin: 'null' }
    ];

    for (const headers of refused) {
      expect(await getUpgradeStatus(port, headers)).toBe(403);
    }

    expect(seen).toHaveLength(0);

    const allowed: Record<string, string>[] = [
      {},
      { Host: `localhost:${port}` },
      { Host: `[::1]:${port}` },
      { Origin: 'http://localhost:3000' },
      { Origin: 'http://127.0.0.1' }
    ];

    for (const headers of allowed) {
      expect(await getUpgradeStatus(port, headers)).toBe(101);
    }
  });

  test('ends a tls handshake at once and stays open', async () => {
    const { url } = await startVibekord();
    const { port } = await startListener(url);
    const startedAt = performance.now();

    await new Promise<void>((resolve) => {
      const socket = connectTls({ port, host: '127.0.0.1' });

      socket.on('error', () => {});
      socket.on('close', () => resolve());
    });

    expect(performance.now() - startedAt).toBeLessThan(1000);

    await expectEcho(await openSocket(port), 'still here');
  });

  test('does not answer plain http', async () => {
    const { url } = await startVibekord();
    const { port } = await startListener(url);
    const response = await fetch(`http://127.0.0.1:${port}/`);

    expect(response.status).toBe(426);
  });

  test('only listens on loopback', async () => {
    const { url } = await startVibekord();
    const { port } = await startListener(url);
    const addresses = Object.values(networkInterfaces())
      .flatMap((entries) => entries ?? [])
      .filter(({ internal, family }) => !internal && family === 'IPv4');

    for (const { address } of addresses) {
      expect(await canConnect(port, address)).toBe(false);
    }

    expect(await canConnect(port, '127.0.0.1')).toBe(true);
  });

  test('gives nothing back for a port of another program', async () => {
    const { url, port } = await startVibekord();
    const listener = await createTunnelListener({
      port,
      serverUrl: url,
      requestTicket: async () => null,
      onChange: () => {}
    });

    expect(listener).toBeUndefined();
  });

  test('does not answer the program before the service did', async () => {
    const { url } = await startVibekord();
    const { port, listener } = await startListener(url, async () => ({
      ticket: 'refused',
      token: 'token'
    }));

    expect(await getUpgradeStatus(port)).toBe(502);
    expect(listener.hasFailed()).toBe(true);
    expect(listener.getConnectionCount()).toBe(0);
  });

  test('refuses programs while there is no access', async () => {
    const { url, seen } = await startVibekord();
    const { port, listener } = await startListener(url, async () => null);

    expect(await getUpgradeStatus(port)).toBe(503);
    expect(listener.hasFailed()).toBe(true);
    expect(seen).toHaveLength(0);
  });

  test('keeps the port when the server goes away and comes back', async () => {
    const first = await startVibekord();
    const { port, listener } = await startListener(first.url);
    const ws = await openSocket(port);
    const closed = waitForClose(ws);

    first.stop();

    const { code } = await closed;

    expect(code).not.toBe(1000);
    expect(await getUpgradeStatus(port)).toBe(502);

    await startVibekord(first.port);
    await expectEcho(await openSocket(port), 'back');

    expect(listener.hasFailed()).toBe(false);
  });

  test('ends the connections and frees the port on close', async () => {
    const { url } = await startVibekord();
    const { port, listener } = await startListener(url);
    const ws = await openSocket(port);
    const closed = waitForClose(ws);

    listener.close();
    await closed;

    expect(await canConnect(port, '127.0.0.1')).toBe(false);
  });
});
