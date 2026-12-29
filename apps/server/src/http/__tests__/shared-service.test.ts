import {
  Permission,
  SHARED_SERVICE_PATH,
  UploadHeaders,
  type TSharedServicesState
} from '@sharkord/shared';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test
} from 'bun:test';
import { randomBytes } from 'crypto';
import type http from 'http';
import type { AddressInfo } from 'net';
import { Readable } from 'stream';
import { WebSocket } from 'ws';
import { createHttpServer } from '..';
import {
  createFakeSocket,
  getMockedToken,
  initTest
} from '../../__tests__/helpers';
import { findTestLog, tdb, testLogs } from '../../__tests__/setup';
import { setPluginStorageValue } from '../../db/mutations/plugin-storage';
import { pluginStorage, rolePermissions } from '../../db/schema';
import { STUN_PORT } from '../../helpers/direct-connections';
import * as publicUrl from '../../helpers/fetch-public-url';
import { endLoginAccess } from '../../helpers/login-access';
import {
  banUser,
  kickUser,
  serverUserSessions
} from '../../helpers/moderation';
import { forgetServiceIcons } from '../../helpers/service-icons';
import {
  loadSharedServicesSettings,
  setSharedServicesSettings,
  setSteamGridDbKey
} from '../../helpers/shared-services-settings';
import {
  endAllSharing,
  getSharedServiceConnectionCount,
  MAX_CONNECTIONS_PER_USER,
  MAX_SERVICES_PER_USER
} from '../../runtimes/shared-services';
import { createWsServer } from '../../utils/wss';

const MEMBER_ROLE_ID = 2;
const offer = {
  name: 'Minecraft',
  ports: [{ protocol: 'tcp' as const, port: 25565 }],
  allowedUserIds: null
};

const DIRECT = { allowDirect: true, stunServer: '' };

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const KEY = 'abc123';

const originalFetch = globalThis.fetch;

type TIconSources = {
  steam?: { name: string; icon: string }[];
  grid?: { games: { id: number; name: string }[]; icon: string };
  isGridDown?: boolean;
  image?: Buffer;
};

// nothing in here may ask the real services
const mockIconSources = ({
  steam = [],
  grid,
  isGridDown = false,
  image = PNG
}: TIconSources = {}) => {
  const asked: string[] = [];
  const answer = (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);

    if (url.includes('steamcommunity.com')) return Response.json(steam);

    if (isGridDown || headers.get('authorization') !== `Bearer ${KEY}`) {
      return new Response('', { status: isGridDown ? 503 : 401 });
    }

    if (url.includes('/icons/game/')) {
      return Response.json({ data: grid ? [{ url: grid.icon }] : [] });
    }

    return Response.json({ data: grid?.games ?? [] });
  };

  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (
        input: Parameters<typeof fetch>[0],
        init?: Parameters<typeof fetch>[1]
      ) => {
        const url = String(input);

        if (url.startsWith('http://')) return originalFetch(input, init);

        asked.push(url);

        return answer(url, init);
      },
      { preconnect: originalFetch.preconnect }
    )
  );
  spyOn(publicUrl, 'fetchPublicUrl').mockImplementation(async (url) => {
    asked.push(url);

    return {
      status: 200,
      headers: new Headers(),
      body: Readable.from([image]) as http.IncomingMessage,
      url
    };
  });

  return asked;
};

const waitFor = async (condition: () => boolean, timeoutMs = 5_000) => {
  const deadline = Date.now() + timeoutMs;

  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');

    await Bun.sleep(5);
  }
};

const grant = (...permissions: Permission[]) =>
  tdb
    .insert(rolePermissions)
    .values(
      permissions.map((permission) => ({
        roleId: MEMBER_ROLE_ID,
        permission,
        createdAt: Date.now()
      }))
    )
    .onConflictDoNothing();

const setMemberPermissions = async (permissions: Permission[]) => {
  const { caller } = await initTest(1);
  const roles = await caller.roles.getAll();
  const role = roles.find(({ id }) => id === MEMBER_ROLE_ID)!;
  const others = role.permissions.filter(
    (permission) =>
      permission !== Permission.SHARE_SERVICES &&
      permission !== Permission.USE_SHARED_SERVICES
  );

  await caller.roles.update({
    roleId: role.id,
    name: role.name,
    color: role.color,
    permissions: [...others, ...permissions],
    storageQuotaOverrideEnabled: role.storageQuotaOverrideEnabled,
    storageSpaceQuota: role.storageSpaceQuota
  });
};

describe('shared services', () => {
  let server: http.Server;
  let url: string;
  let host: Awaited<ReturnType<typeof signIn>>;
  let guest: Awaited<ReturnType<typeof signIn>>;
  const cleanups: (() => void)[] = [];

  const signIn = async (userId: number) => {
    const socket = createFakeSocket();
    const signedIn = await initTest(userId, { socket });

    cleanups.push(() => endLoginAccess(socket));

    return { ...signedIn, socket, userId };
  };

  const watch = async ({ caller }: Pick<typeof host, 'caller'>) => {
    const states: (TSharedServicesState | null)[] = [];
    const changes = await caller.sharedServices.onChange();
    const subscription = changes.subscribe({
      next: (state) => states.push(state)
    });

    cleanups.push(() => subscription.unsubscribe());
    await waitFor(() => states.length > 0);

    return { states, latest: () => states.at(-1) };
  };

  // connects one app the way the desktop app does
  const dial = (ticket: string, token: string) => {
    const ws = new WebSocket(url, {
      perMessageDeflate: false,
      headers: {
        Authorization: `Bearer ${ticket}`,
        [UploadHeaders.TOKEN]: token
      }
    });
    const received: Buffer[] = [];
    const side = { ws, received, isReady: false, code: 0, status: 0 };

    ws.on('error', () => {});
    ws.on('unexpected-response', (_req, res) => {
      side.status = res.statusCode ?? 0;
    });
    ws.on('message', (data: Buffer, isBinary) => {
      if (isBinary) received.push(data);
      else side.isReady = data.toString() === 'ready';
    });
    ws.on('close', (code) => {
      side.code = code;
    });
    cleanups.push(() => ws.terminate());

    return side;
  };

  const connect = async (serviceId: string, from = guest) => {
    const { connectionId, ticket } = await from.caller.sharedServices.connect({
      serviceId
    });
    const guestSide = dial(ticket, from.mockedToken);
    const hostTicket = await host.caller.sharedServices.join({ connectionId });
    const hostSide = dial(hostTicket, host.mockedToken);

    await waitFor(() => guestSide.isReady && hostSide.isReady);

    return { guestSide, hostSide, connectionId };
  };

  const expectEnded = async ({
    guestSide,
    hostSide
  }: Awaited<ReturnType<typeof connect>>) => {
    await waitFor(() => guestSide.code !== 0 && hostSide.code !== 0);

    expect(getSharedServiceConnectionCount()).toBe(0);
  };

  beforeAll(async () => {
    server = await createHttpServer(0, '127.0.0.1');
    await createWsServer(server);

    const { port } = server.address() as AddressInfo;

    url = `ws://127.0.0.1:${port}${SHARED_SERVICE_PATH}`;
  });

  beforeEach(async () => {
    mockIconSources();
    forgetServiceIcons();
    await setSteamGridDbKey('');
    await setSharedServicesSettings({
      ...DIRECT,
      enabled: true,
      maxMbitPerUser: 1_000
    });
    await grant(Permission.SHARE_SERVICES, Permission.USE_SHARED_SERVICES);

    host = await signIn(1);
    guest = await signIn(2);
  });

  afterEach(async () => {
    endAllSharing();

    for (const cleanup of cleanups.splice(0)) cleanup();

    // a fresh database has no settings, so this goes back to the default
    await setSharedServicesSettings({
      ...DIRECT,
      enabled: false,
      maxMbitPerUser: 50
    });
  });

  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  describe('settings', () => {
    test('should be turned off until somebody turns it on', async () => {
      await tdb.delete(pluginStorage);
      await loadSharedServicesSettings();

      const { latest } = await watch(host);

      expect(latest()).toBeNull();
      expect(await host.caller.sharedServices.getSettings()).toEqual({
        ...DIRECT,
        enabled: false,
        maxMbitPerUser: 50,
        stunPort: STUN_PORT,
        hasSteamGridDbKey: false
      });
      expect(host.caller.sharedServices.share(offer)).rejects.toThrow(
        'Shared services are turned off on this server.'
      );
    });

    test('should be stored', async () => {
      const settings = { enabled: true, maxMbitPerUser: 7 };

      await host.caller.sharedServices.updateSettings(settings);
      await loadSharedServicesSettings();

      expect(await host.caller.sharedServices.getSettings()).toEqual({
        ...DIRECT,
        ...settings,
        stunPort: STUN_PORT,
        hasSteamGridDbKey: false
      });
    });

    test('should keep what was stored before direct connections', async () => {
      await tdb.delete(pluginStorage);
      await setPluginStorageValue('@vibekord', 'shared-services', {
        enabled: true,
        maxMbitPerUser: 7
      });
      await loadSharedServicesSettings();

      expect(await host.caller.sharedServices.getSettings()).toEqual({
        ...DIRECT,
        enabled: true,
        maxMbitPerUser: 7,
        stunPort: STUN_PORT,
        hasSteamGridDbKey: false
      });
    });

    test('should tell the apps whether they may connect directly', async () => {
      const { latest } = await watch(guest);
      const { updateSettings } = host.caller.sharedServices;

      expect(latest()?.direct).toEqual({ stunServer: '' });

      await updateSettings({ stunServer: ' STUN.example.com:3478 ' });
      await waitFor(
        () => latest()?.direct?.stunServer === 'stun:stun.example.com:3478'
      );

      await updateSettings({ allowDirect: false });
      await waitFor(() => latest()?.direct === undefined);
      expect(latest()?.canUse).toBe(true);

      for (const stunServer of ['turn:example.com', 'a b', 'example.com/x']) {
        expect(updateSettings({ stunServer })).rejects.toThrow();
      }
    });

    test('should need the permission and valid values', async () => {
      const settings = { enabled: true, maxMbitPerUser: 7 };

      expect(guest.caller.sharedServices.getSettings()).rejects.toThrow(
        'Insufficient permissions'
      );
      expect(
        guest.caller.sharedServices.updateSettings(settings)
      ).rejects.toThrow('Insufficient permissions');
      expect(
        host.caller.sharedServices.updateSettings({
          ...settings,
          maxMbitPerUser: 0
        })
      ).rejects.toThrow();
    });

    test('turning it off should end everything at once', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);
      const connection = await connect(serviceId);
      const { latest } = await watch(guest);

      expect(latest()?.services).toHaveLength(1);

      await host.caller.sharedServices.updateSettings({
        enabled: false,
        maxMbitPerUser: 50
      });

      await expectEnded(connection);
      await waitFor(() => latest() === null);
      expect(
        guest.caller.sharedServices.connect({ serviceId })
      ).rejects.toThrow('This service is no longer shared.');
    });
  });

  describe('sharing', () => {
    test('should show the service, and who is connected to its host and those people', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);
      const ofHost = await watch(host);
      const ofGuest = await watch(guest);
      const other = await signIn(3);
      const ofOther = await watch(other);

      await connect(serviceId);
      await waitFor(
        () => ofHost.latest()?.services[0]?.connectedUserIds.length === 1
      );

      const expected = {
        id: serviceId,
        userId: 1,
        name: 'Minecraft',
        game: 'Minecraft',
        ports: offer.ports,
        isRestricted: false
      };

      expect(ofHost.latest()?.services).toEqual([
        { ...expected, isOwn: true, connectedUserIds: [2] }
      ]);
      expect(ofGuest.latest()?.services).toEqual([
        { ...expected, isOwn: false, connectedUserIds: [2] }
      ]);
      expect(ofOther.latest()?.services).toEqual([
        { ...expected, isOwn: false, connectedUserIds: [] }
      ]);
    });

    test('should need the permission', async () => {
      await setMemberPermissions([Permission.USE_SHARED_SERVICES]);

      expect(guest.caller.sharedServices.share(offer)).rejects.toThrow(
        'Insufficient permissions'
      );
    });

    test('should need a login that is still active', async () => {
      endLoginAccess(host.socket);

      expect(host.caller.sharedServices.share(offer)).rejects.toThrow(
        'You must be authenticated to perform this action.'
      );
    });

    test('should refuse invalid offers', async () => {
      const { share } = host.caller.sharedServices;
      const [port] = offer.ports;

      const invalid = [
        { ...offer, name: ' ' },
        { ...offer, ports: [] },
        { ...offer, ports: [port!, port!] },
        { ...offer, ports: [{ protocol: 'tcp' as const, port: 80 }] },
        { ...offer, allowedUserIds: [] }
      ];

      for (const input of invalid) {
        expect(share(input)).rejects.toThrow();
      }
    });

    test('should limit the services of one user', async () => {
      for (let index = 0; index < MAX_SERVICES_PER_USER; index++) {
        await host.caller.sharedServices.share(offer);
      }

      expect(host.caller.sharedServices.share(offer)).rejects.toThrow(
        'You are sharing too many services. Stop one first.'
      );
    });

    test('should hide a service from everybody who was not chosen', async () => {
      const serviceId = await host.caller.sharedServices.share({
        ...offer,
        allowedUserIds: [3]
      });
      const { latest } = await watch(guest);

      expect(latest()?.services).toEqual([]);
      expect(
        guest.caller.sharedServices.connect({ serviceId })
      ).rejects.toThrow('This service is no longer shared.');
    });

    test('should only be stopped by its host', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);
      const connection = await connect(serviceId);

      expect(guest.caller.sharedServices.stop({ serviceId })).rejects.toThrow(
        'This service is no longer shared.'
      );
      expect(getSharedServiceConnectionCount()).toBe(1);

      await host.caller.sharedServices.stop({ serviceId });
      await expectEnded(connection);

      expect(host.caller.sharedServices.stop({ serviceId })).rejects.toThrow(
        'This service is no longer shared.'
      );
    });

    test('should end for a removed user and keep them out', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);
      const connection = await connect(serviceId);

      expect(
        guest.caller.sharedServices.removeUser({ serviceId, userId: 1 })
      ).rejects.toThrow('This service is no longer shared.');

      await host.caller.sharedServices.removeUser({ serviceId, userId: 2 });
      await expectEnded(connection);

      expect(
        guest.caller.sharedServices.connect({ serviceId })
      ).rejects.toThrow('This service is no longer shared.');
    });
  });

  describe('icons', () => {
    const getIcon = async (input: Parameters<typeof share>[0] = offer) => {
      await share(input);

      const { latest } = await watch(guest);

      await waitFor(() => !!latest()?.services[0]?.icon);

      return latest()?.services[0]?.icon ?? '';
    };
    const share = (input: Record<string, unknown>) =>
      host.caller.sharedServices.share({ ...offer, ...input });
    const steam = [
      { name: 'Factorio 2', icon: 'https://steam.test/other.jpg' },
      { name: 'Factorio', icon: 'https://steam.test/factorio.jpg' }
    ];
    const grid = {
      games: [{ id: 7, name: 'Factorio' }],
      icon: 'https://grid.test/factorio.png'
    };

    test('should come from Steam without a key', async () => {
      const asked = mockIconSources({ steam });
      const icon = await getIcon({ name: 'Our world', game: 'factorio' });
      const { port } = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}${icon}`);

      expect(asked).toEqual([
        'https://steamcommunity.com/actions/SearchApps/Factorio',
        'https://steam.test/factorio.jpg'
      ]);
      expect(response.headers.get('content-type')).toBe('image/png');
      expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG);
    });

    test('should always come from SteamGridDB when there is a key', async () => {
      const asked = mockIconSources({ steam, grid });

      await setSteamGridDbKey(KEY);
      await getIcon({ name: 'Factorio' });

      expect(asked.at(-1)).toBe(grid.icon);
      expect(asked.some((url) => url.includes('steam.test'))).toBeFalse();
    });

    test('should replace the icons that are there when the key changes', async () => {
      const asked = mockIconSources({ steam, grid });
      const before = await getIcon({ name: 'Factorio' });

      await host.caller.sharedServices.updateSteamGridDbKey({ key: KEY });

      const { latest } = await watch(guest);

      await waitFor(() => !!latest()?.services[0]?.icon);

      expect(latest()?.services[0]?.icon).not.toBe(before);
      expect(asked.at(-1)).toBe(grid.icon);
      expect(await host.caller.sharedServices.getSettings()).toMatchObject({
        hasSteamGridDbKey: true
      });
    });

    test('should use Steam while SteamGridDB is down and ask it again later', async () => {
      const asked = mockIconSources({ steam, isGridDown: true });

      await setSteamGridDbKey(KEY);
      await getIcon({ name: 'Factorio' });

      expect(asked.at(-1)).toBe('https://steam.test/factorio.jpg');

      const askedLater = mockIconSources({ steam, grid });

      await share({ name: 'Factorio' });
      await waitFor(() => askedLater.includes(grid.icon));
    });

    test('should never send a name that is not a game anywhere', async () => {
      const asked = mockIconSources({ steam });

      await share({ name: 'Private notes of Jo', game: 'My own thing' });

      const { latest } = await watch(guest);

      expect(latest()?.services[0]?.game).toBeUndefined();
      expect(asked).toEqual([]);
    });

    test('should refuse files that are not images', async () => {
      const asked = mockIconSources({ steam, image: Buffer.from('<svg/>') });

      await share({ name: 'Factorio' });
      await waitFor(() => asked.length === 2);
      await Bun.sleep(20);

      const { latest } = await watch(guest);

      expect(latest()?.services[0]?.icon).toBeUndefined();
    });

    test('should not be found without the id', async () => {
      const { port } = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}/service-icon/x`);

      expect(response.status).toBe(404);
    });

    test('should check the key, keep it secret and remove it again', async () => {
      const { updateSteamGridDbKey, getSettings } = host.caller.sharedServices;

      expect(updateSteamGridDbKey({ key: 'wrong1' })).rejects.toThrow(
        'SteamGridDB did not accept this key. Check it and try again.'
      );
      expect(updateSteamGridDbKey({ key: 'no spaces' })).rejects.toThrow();
      expect(
        guest.caller.sharedServices.updateSteamGridDbKey({ key: KEY })
      ).rejects.toThrow('Insufficient permissions');

      await updateSteamGridDbKey({ key: KEY });
      await loadSharedServicesSettings();

      const settings = await getSettings();

      expect(settings.hasSteamGridDbKey).toBeTrue();
      expect(JSON.stringify(settings)).not.toContain(KEY);

      await updateSteamGridDbKey({ key: '' });

      const { hasSteamGridDbKey } = await getSettings();

      expect(hasSteamGridDbKey).toBeFalse();
    });
  });

  describe('connecting', () => {
    test('should pass messages on unchanged and in order', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);
      const { guestSide, hostSide } = await connect(serviceId);
      const messages = Array.from({ length: 200 }, () => randomBytes(60_000));

      for (const message of messages) {
        guestSide.ws.send(message);
        hostSide.ws.send(message);
      }

      await waitFor(
        () =>
          guestSide.received.length === 200 && hostSide.received.length === 200
      );

      const sent = Buffer.concat(messages);

      expect(Buffer.concat(guestSide.received).equals(sent)).toBe(true);
      expect(Buffer.concat(hostSide.received).equals(sent)).toBe(true);
    });

    test('should keep to the bandwidth of a user', async () => {
      await setSharedServicesSettings({
        ...DIRECT,
        enabled: true,
        maxMbitPerUser: 16
      });

      const serviceId = await host.caller.sharedServices.share(offer);
      const { guestSide, hostSide } = await connect(serviceId);
      const startedAt = performance.now();

      // 3 MB at 2 MB per second. what was on its way already is let through, but
      // whatever follows has to wait for it
      for (let index = 0; index < 60; index++) {
        hostSide.ws.send(randomBytes(50_000));
      }

      await waitFor(() => guestSide.received.length >= 59);
      await Bun.sleep(50);
      hostSide.ws.send(randomBytes(10));
      await waitFor(() => guestSide.received.length === 61);

      const elapsedMs = performance.now() - startedAt;

      expect(elapsedMs).toBeGreaterThan(1_100);
      expect(elapsedMs).toBeLessThan(4_000);
    });

    test('should need the permission', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);

      await setMemberPermissions([Permission.SHARE_SERVICES]);

      expect(
        guest.caller.sharedServices.connect({ serviceId })
      ).rejects.toThrow('Insufficient permissions');

      const { latest } = await watch(guest);

      expect(latest()).toMatchObject({
        canShare: true,
        canUse: false,
        services: []
      });
    });

    test('should need a login that is still active', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);

      endLoginAccess(guest.socket);

      expect(
        guest.caller.sharedServices.connect({ serviceId })
      ).rejects.toThrow('You must be authenticated to perform this action.');
    });

    test('should limit the connections of one user', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);

      for (let index = 0; index < MAX_CONNECTIONS_PER_USER; index++) {
        await guest.caller.sharedServices.connect({ serviceId });
      }

      expect(
        guest.caller.sharedServices.connect({ serviceId })
      ).rejects.toThrow('There are too many connections. Close one first.');
    });

    test('should tell only the host, whose app alone can join', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);
      const joins: unknown[] = [];
      const others: unknown[] = [];
      const ofHost = await host.caller.sharedServices.onJoin();
      const ofGuest = await guest.caller.sharedServices.onJoin();
      const subscriptions = [
        ofHost.subscribe({ next: (join) => joins.push(join) }),
        ofGuest.subscribe({ next: (join) => others.push(join) })
      ];

      const { connectionId } = await guest.caller.sharedServices.connect({
        serviceId
      });

      for (const subscription of subscriptions) subscription.unsubscribe();

      expect(joins).toEqual([{ serviceId, connectionId, userId: 2 }]);
      expect(others).toEqual([]);
      expect(
        guest.caller.sharedServices.join({ connectionId })
      ).rejects.toThrow('This connection does not exist anymore.');
    });

    test('should accept a ticket once and only with its own login', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);
      const { connect: request } = guest.caller.sharedServices;
      const first = await request({ serviceId });
      const foreign = dial(first.ticket, host.mockedToken);

      await waitFor(() => foreign.status !== 0);
      expect(foreign.status).toBe(401);

      const spent = dial(first.ticket, guest.mockedToken);

      await waitFor(() => spent.status !== 0);
      expect(spent.status).toBe(401);

      const unknown = dial('0'.repeat(64), await getMockedToken(2));

      await waitFor(() => unknown.status !== 0);
      expect(unknown.status).toBe(401);
    });

    test('should end when somebody sends before the other side is there', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);
      const { ticket } = await guest.caller.sharedServices.connect({
        serviceId
      });
      const side = dial(ticket, guest.mockedToken);

      side.ws.on('open', () => side.ws.send('early'));

      await waitFor(() => side.code !== 0);
      expect(getSharedServiceConnectionCount()).toBe(0);
    });

    test('should end for both when one side is gone', async () => {
      const serviceId = await host.caller.sharedServices.share(offer);
      const connection = await connect(serviceId);

      connection.guestSide.ws.terminate();
      await expectEnded(connection);
    });
  });

  test('should log who shared what, with whom and why it ended', async () => {
    const serviceId = await host.caller.sharedServices.share({
      ...offer,
      name: 'My "game"'
    });
    const connection = await connect(serviceId);

    connection.guestSide.ws.send(Buffer.alloc(50_000));
    connection.guestSide.ws.send(Buffer.alloc(50_000));
    await waitFor(() => connection.hostSide.received.length === 2);
    connection.guestSide.ws.terminate();
    await expectEnded(connection);
    await host.caller.sharedServices.stop({ serviceId });

    const lines = testLogs
      .filter(({ message }) => message.includes('[Shared services]'))
      .map(({ level, message }) => `${level} ${message}`);

    expect(lines).toHaveLength(4);
    expect(lines[0]).toEndWith('"My \\"game\\"" tcp 25565');
    expect(lines[1]).toContain('connected to');
    expect(lines[2]).toContain('disconnected from');
    expect(lines[2]).toEndWith('0.0 0.1 The other side is gone');
    expect(lines[3]).toEndWith('The service was stopped');
    expect(lines.every((line) => line.startsWith('info'))).toBe(true);
    expect(findTestLog('info', host.mockedToken)).toBeUndefined();
  });

  describe('losing the access', () => {
    const cases: [string, () => unknown][] = [
      ['signing out', () => endLoginAccess(guest.socket)],
      ['the host signing out', () => endLoginAccess(host.socket)],
      [
        'a kick',
        () =>
          kickUser(2, undefined, 1, {
            count: () => 1,
            close: () => {}
          })
      ],
      ['a ban', () => banUser(2, undefined, 1, serverUserSessions(2))],
      [
        'losing the permission',
        () => setMemberPermissions([Permission.SHARE_SERVICES])
      ]
    ];

    for (const [name, end] of cases) {
      test(`should end the connection after ${name}`, async () => {
        const serviceId = await host.caller.sharedServices.share(offer);
        const connection = await connect(serviceId);

        await end();
        await expectEnded(connection);
      });
    }

    test('should stop what somebody shares without the permission', async () => {
      await guest.caller.sharedServices.share(offer);

      const { latest } = await watch(host);

      expect(latest()?.services).toHaveLength(1);

      await setMemberPermissions([Permission.USE_SHARED_SERVICES]);
      await waitFor(() => latest()?.services.length === 0);
    });
  });
});
