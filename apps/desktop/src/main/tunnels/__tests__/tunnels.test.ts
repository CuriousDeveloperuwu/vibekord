import type { TDesktopTunnelRequest } from '@sharkord/shared';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TServer } from '../../../shared/types';
import { createServerController } from '../../servers/server-controller';
import { readStore, writeStore } from '../../servers/server-store';
import type { TServerViews } from '../../views/server-views';
import { choosePort } from '../tunnel-ports';
import { createTunnels } from '../tunnels';

const server: TServer = {
  id: 'one',
  name: 'One',
  url: 'http://127.0.0.1:1',
  iconUrl: null
};
const other: TServer = { ...server, id: 'two', url: 'http://127.0.0.1:2' };

const noTicket = async () => null;

let directory = '';
let file = '';
let cleanups: (() => void)[] = [];

const occupy = (port = 0) =>
  new Promise<{ blocker: Server; port: number }>((resolve, reject) => {
    const blocker = createServer();

    blocker.once('error', reject);
    blocker.listen(port, '127.0.0.1', () => {
      const { port: chosen } = blocker.address() as AddressInfo;

      cleanups.push(() => blocker.close());
      resolve({ blocker, port: chosen });
    });
  });

const free = (blocker: Server) =>
  new Promise((resolve) => blocker.close(resolve));

const getFreePort = async () => {
  const { blocker, port } = await occupy();

  await free(blocker);

  return port;
};

const getRequest = (
  tunnelId: string,
  preferredPort?: number
): TDesktopTunnelRequest => ({
  pluginId: 'plugin',
  pluginName: 'Plugin',
  tunnelId,
  name: 'Service',
  preferredPort
});

/** the real store, controller and ports, without the windows */
const startApp = (confirm = async () => true) => {
  const views = new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === 'getTunnels') return () => tunnels.getAll();
        if (name === 'closeTunnels') return tunnels.closeServer;
        if (name === 'getSettingsPaneIds') return () => [];

        return () => undefined;
      }
    }
  ) as TServerViews;

  const tunnels = createTunnels(
    {
      confirm,
      getPort: (key) => controller.getTunnelPort(key),
      getReservedPorts: (key) => controller.getReservedTunnelPorts(key),
      rememberPort: (key, port) => controller.rememberTunnelPort(key, port)
    },
    () => {}
  );

  const controller = createServerController(
    file,
    views,
    () => {},
    async () => new Response()
  );

  const quit = () => {
    tunnels.closeServer(server.id);
    tunnels.closeServer(other.id);
  };

  cleanups.push(quit);

  return { tunnels, controller, quit };
};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'tunnels-'));
  file = join(directory, 'servers.json');
  cleanups = [];

  writeStore(file, {
    ...readStore(file),
    servers: [server, other],
    selectedId: server.id
  });
});

afterEach(() => {
  for (const cleanup of cleanups) cleanup();

  rmSync(directory, { recursive: true, force: true });
});

describe('tunnel ports', () => {
  test('uses the wished port and has it again after a restart', async () => {
    const preferred = await getFreePort();
    const first = startApp();
    const opened = await first.tunnels.open(
      server,
      getRequest('a', preferred),
      noTicket
    );

    expect(opened?.port).toBe(preferred);
    expect(opened?.usualPort).toBeUndefined();

    first.quit();

    // the wish of the plugin does not matter any more
    const second = startApp();
    const again = await second.tunnels.open(
      server,
      getRequest('a', await getFreePort()),
      noTicket
    );

    expect(again?.port).toBe(preferred);
  });

  test('keeps a port that was free by chance after a restart', async () => {
    const first = startApp();
    const opened = await first.tunnels.open(server, getRequest('a'), noTicket);

    first.quit();

    const second = startApp();
    const again = await second.tunnels.open(server, getRequest('a'), noTicket);

    expect(opened?.port).toBeNumber();
    expect(again?.port).toBe(opened!.port);
  });

  test('gives two services with the same wish different lasting ports', async () => {
    const preferred = await getFreePort();
    const first = startApp();
    const [a, b] = await Promise.all([
      first.tunnels.open(server, getRequest('a', preferred), noTicket),
      first.tunnels.open(other, getRequest('a', preferred), noTicket)
    ]);

    expect(a?.port).toBe(preferred);
    expect(b?.port).not.toBe(preferred);
    expect(b?.usualPort).toBeUndefined();

    first.quit();

    // the other way round, so that the wish is free when the second one asks
    const second = startApp();
    const againB = await second.tunnels.open(
      other,
      getRequest('a', preferred),
      noTicket
    );
    const againA = await second.tunnels.open(
      server,
      getRequest('a', preferred),
      noTicket
    );

    expect(againB?.port).toBe(b!.port);
    expect(againA?.port).toBe(preferred);
  });

  test('remembers another port when the wish is taken the first time', async () => {
    const { blocker, port: preferred } = await occupy();
    const app = startApp();
    const opened = await app.tunnels.open(
      server,
      getRequest('a', preferred),
      noTicket
    );

    expect(opened?.port).not.toBe(preferred);
    expect(opened?.usualPort).toBeUndefined();

    app.quit();
    await free(blocker);

    const again = await app.tunnels.open(
      server,
      getRequest('a', preferred),
      noTicket
    );

    expect(again?.port).toBe(opened!.port);
  });

  test('replaces a taken remembered port only for now', async () => {
    const preferred = await getFreePort();
    const app = startApp();

    await app.tunnels.open(server, getRequest('a', preferred), noTicket);
    app.quit();

    const { blocker } = await occupy(preferred);
    const replaced = await app.tunnels.open(
      server,
      getRequest('a', preferred),
      noTicket
    );

    expect(replaced?.port).not.toBe(preferred);
    expect(replaced?.usualPort).toBe(preferred);

    app.quit();
    await free(blocker);

    const again = await app.tunnels.open(
      server,
      getRequest('a', preferred),
      noTicket
    );

    expect(again?.port).toBe(preferred);
    expect(again?.usualPort).toBeUndefined();
  });

  test('gives up when no port is free', async () => {
    const attempt = choosePort({
      reserved: new Set(),
      listen: async () => undefined
    });

    await expect(attempt).rejects.toThrow('No free local port was found');
  });
});

describe('tunnels', () => {
  test('opens the same tunnel once and several of a plugin at a time', async () => {
    const { tunnels } = startApp();
    const [a, sameA, b] = await Promise.all([
      tunnels.open(server, getRequest('a'), noTicket),
      tunnels.open(server, getRequest('a'), noTicket),
      tunnels.open(server, getRequest('b'), noTicket)
    ]);

    expect(sameA?.port).toBe(a!.port);
    expect(b?.port).not.toBe(a!.port);
    expect(tunnels.getOfServer(server.id)).toHaveLength(2);

    tunnels.close({ serverId: server.id, pluginId: 'plugin', tunnelId: 'a' });

    expect(tunnels.getOfServer(server.id)).toEqual([b!]);
  });

  test('opens nothing without the permission', async () => {
    const { tunnels, controller } = startApp(async () => false);
    const opened = await tunnels.open(server, getRequest('a'), noTicket);

    expect(opened).toBeNull();
    expect(tunnels.getAll()).toEqual([]);
    expect(
      controller.getTunnelPort({
        serverId: server.id,
        pluginId: 'plugin',
        tunnelId: 'a'
      })
    ).toBeUndefined();
  });

  test('opens nothing when the user logs out during the question', async () => {
    let answer = (_isAllowed: boolean) => {};
    const { tunnels } = startApp(
      () => new Promise<boolean>((resolve) => (answer = resolve))
    );
    const opening = tunnels.open(server, getRequest('a'), noTicket);

    await Bun.sleep(1);
    tunnels.closeServer(server.id);
    answer(true);

    expect(await opening).toBeNull();
    expect(tunnels.getAll()).toEqual([]);
  });

  test('revoking closes the tunnels and forgets the ports of that server only', async () => {
    const { tunnels, controller } = startApp();

    controller.allowTunnels(server.id);
    controller.allowTunnels(other.id);

    await tunnels.open(server, getRequest('a'), noTicket);
    const kept = await tunnels.open(other, getRequest('a'), noTicket);

    controller.revokeTunnels(server.id);

    expect(controller.areTunnelsAllowed(server.id)).toBe(false);
    expect(tunnels.getOfServer(server.id)).toEqual([]);
    expect(tunnels.getOfServer(other.id)).toHaveLength(1);

    const { tunnelAllowedIds, tunnelPorts } = readStore(file);

    expect(tunnelAllowedIds).toEqual([other.id]);
    expect(tunnelPorts).toEqual([
      {
        serverId: other.id,
        pluginId: 'plugin',
        tunnelId: 'a',
        port: kept!.port
      }
    ]);
  });
});
