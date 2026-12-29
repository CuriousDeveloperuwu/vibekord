import {
  DisconnectCode,
  OWNER_ROLE_ID,
  PLUGIN_TUNNEL_PATH,
  PLUGIN_TUNNEL_PATH_HEADER,
  ServerEvents,
  UploadHeaders,
  type TPluginTunnelCloseEvent
} from '@sharkord/shared';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test
} from 'bun:test';
import { and, eq } from 'drizzle-orm';
import fs from 'fs/promises';
import http from 'http';
import type { AddressInfo } from 'net';
import path from 'path';
import type { Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import { createHttpServer } from '..';
import {
  createFakeSocket,
  getMockedToken,
  initTest
} from '../../__tests__/helpers';
import { loadMockedPlugins, resetPluginMocks } from '../../__tests__/mocks';
import { tdb } from '../../__tests__/setup';
import { userRoles } from '../../db/schema';
import { endLoginAccess } from '../../helpers/login-access';
import {
  banUser,
  kickUser,
  serverUserSessions
} from '../../helpers/moderation';
import { PLUGINS_PATH } from '../../helpers/paths';
import { pluginManager } from '../../plugins';
import {
  closeRevokedTunnels,
  getTunnelConnectionCount
} from '../../plugins/tunnel-connections';
import { pubsub } from '../../utils/pubsub';
import { createWsServer } from '../../utils/wss';

const pluginId = 'plugin-tunnels';
const tunnelId = 'session-42';
const MB = 1024 * 1024;

type TRequest = { url?: string; host?: string; protocols?: string };

// a service only the server reaches: it greets, echoes, and does what its path says
const createService = async () => {
  const server = http.createServer();
  const sockets = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: 64 * MB,
    handleProtocols: (offered) => [...offered].at(-1) ?? false
  });
  const requests: TRequest[] = [];
  const open = new Set<WebSocket>();
  const refuseWith = (socket: Duplex, head: string) =>
    socket.end(
      `HTTP/1.1 ${head}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
    );

  server.on('upgrade', (req, socket, head) => {
    requests.push({
      url: req.url,
      host: req.headers.host,
      protocols: req.headers['sec-websocket-protocol']
    });

    if (req.url === '/redirect') {
      refuseWith(socket, `302 Found\r\nLocation: ws://${req.headers.host}/`);

      return;
    }

    if (req.url === '/refuse') {
      refuseWith(socket, '403 Forbidden');

      return;
    }

    if (req.url === '/silent') return;

    sockets.handleUpgrade(req, socket, head, (ws) => {
      open.add(ws);
      ws.on('close', () => open.delete(ws));
      ws.send('hello');
      ws.on('message', (data, isBinary) => {
        ws.send(data, { binary: isBinary });
      });
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const { port } = server.address() as AddressInfo;

  return { server, requests, open, host: `127.0.0.1:${port}` };
};

const waitFor = async (condition: () => boolean, timeoutMs = 5_000) => {
  const deadline = Date.now() + timeoutMs;

  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');

    await Bun.sleep(5);
  }
};

describe('plugin tunnels', () => {
  let service: Awaited<ReturnType<typeof createService>>;
  let other: Awaited<ReturnType<typeof createService>>;
  let server: http.Server;
  let serverHost: string;
  let targets: string[];
  let login: Awaited<ReturnType<typeof initTest>> & {
    socket: ReturnType<typeof createFakeSocket>;
  };
  const clients = new Set<WebSocket>();

  const signIn = async (userId = 1) => {
    const socket = createFakeSocket();

    return { ...(await initTest(userId, { socket })), socket };
  };

  const act = (actionName: string, payload: unknown) =>
    login.caller.plugins.executeAction({ pluginId, actionName, payload });

  const getTicket = (id = tunnelId) =>
    login.caller.plugins.createTunnelTicket({ pluginId, tunnelId: id });

  const connect = ({
    ticket,
    token = login.mockedToken,
    servicePath = '/',
    protocols = []
  }: {
    ticket?: string;
    token?: string;
    servicePath?: string;
    protocols?: string[];
  }) => {
    const ws = new WebSocket(
      `ws://${serverHost}${PLUGIN_TUNNEL_PATH}`,
      protocols,
      {
        maxPayload: 64 * MB,
        perMessageDeflate: false,
        headers: {
          ...(ticket ? { authorization: `Bearer ${ticket}` } : {}),
          [UploadHeaders.TOKEN]: token,
          [PLUGIN_TUNNEL_PATH_HEADER]: servicePath
        }
      }
    );
    const received: { data: Buffer; isBinary: boolean }[] = [];
    const state: { close?: { code: number; reason: string }; error?: string } =
      {};

    clients.add(ws);

    ws.on('message', (data, isBinary) =>
      received.push({ data: data as Buffer, isBinary })
    );
    ws.on('error', ({ message }) => {
      state.error ??= message;
    });
    ws.on('close', (code, reason) => {
      state.close = { code, reason: reason.toString() };
    });

    return { ws, received, state };
  };

  // the greeting proves that nothing the service says first gets lost
  const open = async (
    options: Omit<Parameters<typeof connect>[0], 'ticket'> & {
      id?: string;
    } = {}
  ) => {
    const connection = connect({
      ...options,
      ticket: await getTicket(options.id)
    });

    await waitFor(() => connection.received.length === 1);
    expect(connection.received[0]!.data.toString()).toBe('hello');
    connection.received.length = 0;

    return connection;
  };

  const expectRefused = async (
    options: Parameters<typeof connect>[0],
    status: number
  ) => {
    const { state } = connect(options);

    await waitFor(() => !!state.error);
    expect(state.error).toContain(String(status));
  };

  beforeAll(async () => {
    await loadMockedPlugins();

    service = await createService();
    other = await createService();
    targets = [service.host, other.host];

    const manifestPath = path.join(PLUGINS_PATH, pluginId, 'manifest.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8'));

    await fs.writeFile(
      manifestPath,
      JSON.stringify({ ...manifest, tunnels: targets })
    );

    server = await createHttpServer(0, '127.0.0.1');
    await createWsServer(server);

    const { port } = server.address() as AddressInfo;

    serverHost = `127.0.0.1:${port}`;
  });

  beforeEach(async () => {
    await resetPluginMocks();
    await pluginManager.togglePlugin(pluginId, true);

    service.requests.length = 0;
    login = await signIn();

    await login.caller.plugins.setTunnelTargets({ pluginId, targets });
    await act('create', {
      id: tunnelId,
      name: 'Session 42',
      target: `ws://${service.host}`,
      preferredPort: 38281
    });
  });

  afterEach(async () => {
    for (const ws of clients) ws.terminate();

    clients.clear();
    endLoginAccess(login.socket);
    await pluginManager.togglePlugin(pluginId, false);
    await waitFor(() => getTunnelConnectionCount() === 0);
  });

  afterAll(() => {
    server.close();
    service.server.close();
    other.server.close();
  });

  test('should tell the app the name and port, but never the target', async () => {
    const info = await login.caller.plugins.openTunnel({ pluginId, tunnelId });

    expect(info).toEqual({
      id: tunnelId,
      name: 'Session 42',
      preferredPort: 38281
    });
  });

  test('should forward text and binary messages in order', async () => {
    const { ws, received } = await open();

    ws.send('first');
    ws.send(Buffer.from([0, 255, 1]));
    ws.send('');
    ws.send('ünï');

    await waitFor(() => received.length === 4);

    expect(received.map(({ isBinary }) => isBinary)).toEqual([
      false,
      true,
      false,
      false
    ]);
    expect(received[0]!.data.toString()).toBe('first');
    expect([...received[1]!.data]).toEqual([0, 255, 1]);
    expect(received[2]!.data.length).toBe(0);
    expect(received[3]!.data.toString()).toBe('ünï');
  });

  test('should carry messages of several MB up to the limit', async () => {
    const { ws, received, state } = await open();
    const large = Buffer.from(crypto.getRandomValues(new Uint8Array(65_536)));
    const message = Buffer.concat(Array.from({ length: 10 * 16 }, () => large));

    ws.send(message);
    await waitFor(() => received.length === 1, 15_000);
    expect(received[0]!.data.equals(message)).toBe(true);

    ws.send(Buffer.alloc(16 * MB + 1));
    await waitFor(() => !!state.close, 15_000);
    await waitFor(() => service.open.size === 0);
  }, 30_000);

  test('should keep parallel connections and services apart', async () => {
    await act('create', { id: 'second', target: `ws://${other.host}` });

    const connections = await Promise.all([
      open(),
      open(),
      open(),
      open({ id: 'second' }),
      open({ id: 'second' })
    ]);

    expect(service.open.size).toBe(3);
    expect(other.open.size).toBe(2);

    connections.forEach(({ ws }, index) => ws.send(`message ${index}`));

    await waitFor(() => connections.every(({ received }) => received.length));

    connections.forEach(({ received }, index) => {
      expect(received.map(({ data }) => data.toString())).toEqual([
        `message ${index}`
      ]);
    });
  });

  test('should pass close codes in both directions', async () => {
    const first = await open();
    let seen: { code: number; reason: string } | undefined;

    for (const ws of service.open) {
      ws.on('close', (code, reason) => {
        seen = { code, reason: reason.toString() };
      });
    }

    first.ws.close(4123, 'done');
    await waitFor(() => !!seen);
    expect(seen).toEqual({ code: 4123, reason: 'done' });

    const second = await open();

    await waitFor(() => service.open.size === 1);
    for (const ws of service.open) ws.close(4321, 'full');

    await waitFor(() => !!second.state.close);
    expect(second.state.close).toEqual({ code: 4321, reason: 'full' });

    // a service that just disappears
    const third = await open();

    await waitFor(() => service.open.size === 1);
    for (const ws of service.open) ws.terminate();

    await waitFor(() => !!third.state.close);
    expect(third.state.close!.code).toBe(1011);
  });

  test('should hand on path, query and protocol, and answer with the choice of the service', async () => {
    const { ws } = await open({
      servicePath: '/room/a%20b?key=1&x=//y',
      protocols: ['v1', 'v2']
    });

    expect(ws.protocol).toBe('v2');
    expect(service.requests).toEqual([
      { url: '/room/a%20b?key=1&x=//y', host: service.host, protocols: 'v1,v2' }
    ]);
  });

  test('should never let the path change the target', async () => {
    const paths = [
      `//${other.host}/`,
      `///${other.host}`,
      `/\\${other.host}/`,
      `/@${other.host}/`,
      `/.//${other.host}/`,
      `/?@${other.host}`
    ];

    other.requests.length = 0;

    for (const servicePath of paths) await open({ servicePath });

    expect(other.requests).toEqual([]);
    expect(service.requests).toHaveLength(paths.length);

    for (const { host } of service.requests) expect(host).toBe(service.host);

    for (const servicePath of [
      `ws://${other.host}/`,
      `@${other.host}/`,
      '',
      '/a#b',
      '/a b',
      `/${'x'.repeat(5_000)}`
    ]) {
      await expectRefused({ ticket: await getTicket(), servicePath }, 400);
    }

    expect(other.requests).toEqual([]);
  });

  test('should refuse missing, made up, used and foreign tickets', async () => {
    await expectRefused({}, 401);
    await expectRefused({ ticket: 'a'.repeat(64) }, 401);

    const used = await getTicket();
    const first = connect({ ticket: used });

    await waitFor(() => first.received.length === 1);
    await expectRefused({ ticket: used }, 401);

    const otherUser = await signIn(2);

    await expectRefused(
      { ticket: await getTicket(), token: otherUser.mockedToken },
      401
    );

    // the same user, but another login
    await expectRefused(
      { ticket: await getTicket(), token: await getMockedToken(1, 1) },
      401
    );

    endLoginAccess(otherUser.socket);
  });

  test('should refuse who may not use the service', async () => {
    const { caller: user, socket } = await signIn(2);
    const input = { pluginId, tunnelId };

    await expect(user.plugins.openTunnel(input)).rejects.toThrow(
      'Insufficient permissions'
    );
    await expect(user.plugins.createTunnelTicket(input)).rejects.toThrow(
      'Insufficient permissions'
    );
    endLoginAccess(socket);

    const ticket = await getTicket();

    await act('block', 1);

    // asked again for the connection, and with the answer of an unknown tunnel
    await expectRefused({ ticket }, 404);
    await expect(getTicket()).rejects.toThrow('not available to you');
    await expect(getTicket('unknown')).rejects.toThrow('not available to you');
    await expect(
      login.caller.plugins.openTunnel({ pluginId: 'plugin-a', tunnelId })
    ).rejects.toThrow('not available to you');
  });

  test('should only reach targets of the manifest that the owner approved', async () => {
    await expect(
      act('create', { id: 'x', target: 'ws://127.0.0.1:9' })
    ).rejects.toThrow('not listed');
    await expect(
      act('create', { id: 'x', target: `ws://${service.host}/path` })
    ).rejects.toThrow('ws://host:port');
    await expect(
      act('create', { id: tunnelId, target: `ws://${service.host}` })
    ).rejects.toThrow('already exists');
    await expect(
      act('create', {
        id: 'x',
        target: `ws://${service.host}`,
        preferredPort: 80
      })
    ).rejects.toThrow('Invalid tunnel');

    const { ws, state } = await open();
    const ticket = await getTicket();

    await login.caller.plugins.setTunnelTargets({ pluginId, targets: null });

    await waitFor(() => !!state.close);
    expect(ws.readyState).toBe(WebSocket.CLOSED);
    await expectRefused({ ticket }, 401);
    await expect(getTicket()).rejects.toThrow('not approved this service');
  });

  test('should only let the owner approve what the plugin asks for', async () => {
    const { caller: user, socket } = await signIn(2);

    await expect(
      user.plugins.setTunnelTargets({ pluginId, targets })
    ).rejects.toThrow('Only the server owner');
    await expect(
      login.caller.plugins.setTunnelTargets({
        pluginId,
        targets: [service.host]
      })
    ).rejects.toThrow('different services');

    endLoginAccess(socket);

    const info = await pluginManager.getPluginInfo(pluginId);

    expect(info.requestedTunnels).toEqual(targets);
    expect(info.approvedTunnels).toEqual(targets);
  });

  test('should refuse when the service redirects or does not take the connection', async () => {
    await expectRefused(
      { ticket: await getTicket(), servicePath: '/redirect' },
      502
    );
    await expectRefused(
      { ticket: await getTicket(), servicePath: '/refuse' },
      502
    );
    expect(service.requests).toHaveLength(2);
    expect(getTunnelConnectionCount()).toBe(0);
  });

  describe('ending open connections', () => {
    const events: TPluginTunnelCloseEvent[] = [];
    let stop: () => void;

    beforeEach(() => {
      events.length = 0;

      const subscription = pubsub
        .subscribeFor(1, ServerEvents.PLUGIN_TUNNEL_CLOSE)
        .subscribe({ next: (event) => events.push(event) });

      stop = () => subscription.unsubscribe();
    });

    afterEach(() => stop());

    const expectEnd = async (end: () => unknown, isAnnounced: boolean) => {
      const { state } = await open();
      const dialing = connect({
        ticket: await getTicket(),
        servicePath: '/silent'
      });

      await waitFor(() =>
        service.requests.some(({ url }) => url === '/silent')
      );
      await end();

      await waitFor(() => !!state.close && !!dialing.state.error);
      expect(state.close!.code).toBe(1008);
      await waitFor(() => service.open.size === 0);
      expect(getTunnelConnectionCount()).toBe(0);
      expect(events).toEqual(isAnnounced ? [{ pluginId, tunnelId }] : []);
    };

    test('should end with the plugin', () =>
      expectEnd(() => pluginManager.togglePlugin(pluginId, false), true));

    test('should end when the plugin closes the tunnel', () =>
      expectEnd(() => act('close', tunnelId), true));

    test('should end when the plugin disconnects the user', () =>
      expectEnd(() => act('disconnect', { id: tunnelId, userId: 1 }), true));

    test('should end when a role change takes the permission', () =>
      expectEnd(async () => {
        await tdb
          .delete(userRoles)
          .where(
            and(eq(userRoles.userId, 1), eq(userRoles.roleId, OWNER_ROLE_ID))
          );
        await closeRevokedTunnels();
      }, false));

    // both end the token of the login too, so there is no way back in
    test('should end with a kick', async () => {
      const sessions = { ...serverUserSessions(1), count: () => 1 };

      await expectEnd(() => kickUser(1, 'bye', 1, sessions), false);
      await expectRefused({ ticket: await getTicket() }, 401);
    });

    test('should end with a ban', async () => {
      await expectEnd(() => banUser(1, 'bye', 1, serverUserSessions(1)), false);
      await expectRefused({ ticket: await getTicket() }, 401);
    });

    test('should end when the login is ended from another device', async () => {
      const second = await signIn();
      const sessionId = login.socket.session!.id;

      await expectEnd(
        () => second.caller.users.disconnectOwnSession({ sessionId }),
        false
      );
      expect(login.socket.closes[0]!.code).toBe(DisconnectCode.KICKED);
    });
  });

  test('should hold back a sender whose receiver is slow', async () => {
    const { ws, received } = await open();
    const [serviceSocket] = [...service.open];

    ws.pause();

    let sent = 0;

    // the service has far more to say than any buffer on the way may hold
    for (let i = 0; i < 100; i++) {
      serviceSocket!.send(Buffer.alloc(MB), () => sent++);
    }

    await Bun.sleep(1_000);

    const stalledAt = sent;

    expect(stalledAt).toBeLessThan(40);
    await Bun.sleep(300);
    expect(sent).toBe(stalledAt);

    // another connection does not notice
    const quick = await open();

    quick.ws.send('still here');
    await waitFor(() => quick.received.length === 1);

    ws.resume();
    await waitFor(() => received.length === 100, 20_000);
  }, 30_000);

  test('should leave the tRPC socket on every other path', async () => {
    for (const url of ['/?connectionParams=1', '/trpc?connectionParams=1']) {
      const ws = new WebSocket(`ws://${serverHost}${url}`);
      const messages: string[] = [];

      clients.add(ws);
      ws.on('message', (data) => messages.push(data.toString()));
      ws.on('open', () => {
        ws.send(
          JSON.stringify({
            method: 'connectionParams',
            data: { token: login.mockedToken }
          })
        );
        ws.send(
          JSON.stringify({
            id: 1,
            method: 'query',
            params: { path: 'others.handshake' }
          })
        );
      });

      await waitFor(() => messages.some((text) => text.includes('result')));
      expect(messages.join()).toContain('handshakeHash');
    }
  });
});
