import type {
  TDesktopSharedServiceTarget,
  TSharedServiceOffer,
  TSharedServicePort
} from '@sharkord/shared';
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { createSocket } from 'node:dgram';
import {
  connect as connectTcp,
  createServer,
  type AddressInfo,
  type Server,
  type Socket
} from 'node:net';
import { networkInterfaces } from 'node:os';
import { ADDRESSES } from '../addresses';
import { announceLanWorld } from '../announce-lan-world';
import { COOLDOWN_MS } from '../direct-connection';
import { createKeyExchange } from '../encrypted-channel';
import { getOwnPort } from '../local-ports';
import {
  CLOSED_AFTER_MS,
  createSharedServices,
  isSameService,
  WATCH_INTERVAL_MS,
  type TAsk,
  type TServiceKey,
  type TSharedServicesAccess
} from '../shared-services';
import { createPeerNetwork } from './fake-peers';
import { startRelay, waitFor } from './relay';

const MB = 1024 * 1024;

type TShare = Parameters<TSharedServicesAccess['openShareWindow']>[3];

const listen = async (
  handle: (socket: Socket) => void,
  port = 0,
  address = '127.0.0.1'
) => {
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    socket.on('error', () => {});
    handle(socket);
  });

  await new Promise<void>((resolve) => {
    server.listen(port, address, resolve);
  });

  return { server, port: (server.address() as AddressInfo).port };
};

const openUdp = async (port = 0) => {
  const socket = createSocket('udp4');

  await new Promise<void>((resolve) => {
    socket.bind(port, '127.0.0.1', resolve);
  });

  return socket;
};

const localAddresses = Object.values(networkInterfaces())
  .flat()
  .map((entry) => entry?.address);
// both computers are this one, and macos needs an alias on lo0 for the second address
const isTestable =
  process.platform !== 'darwin' || localAddresses.includes('127.0.0.2');

describe.skipIf(!isTestable)('shared services', () => {
  let relay: Awaited<ReturnType<typeof startRelay>>;
  let cleanups: (() => void)[];
  let network: ReturnType<typeof createPeerNetwork>;

  // the page of an app: it asks the server, which is the relay and a list here
  const services = new Map<string, TApp>();

  type TApp = ReturnType<typeof createApp>;

  const createApp = (serverId: string) => {
    const server = {
      id: serverId,
      name: serverId,
      url: relay.url,
      iconUrl: null
    };
    const remembered: (TServiceKey & { address: string })[] = [];
    const asked: string[] = [];
    let share: TShare | undefined;
    let isAllowed = true;
    let isDirectConfirmed = true;
    const askedDirect: string[] = [];
    let openPorts: TSharedServicePort[] = [];

    const access: TSharedServicesAccess = {
      openShareWindow: (_server, _users, _sharedPorts, next) => {
        share = next;
      },
      closeShareWindow: () => {
        share = undefined;
      },
      confirm: async ({ id }) => {
        asked.push(id);

        return isAllowed;
      },
      confirmDirect: async ({ id }) => {
        askedDirect.push(id);

        return isDirectConfirmed;
      },
      openDirectPeer: network.open,
      getAddress: (key) =>
        remembered.find((entry) => isSameService(entry, key))?.address,
      getPorts: ({ userId, name }) =>
        remembered.find(
          (entry) => entry.userId === userId && entry.name === name
        )?.ports,
      getReservedAddresses: (key) =>
        new Set(
          remembered
            .filter((entry) => !isSameService(entry, key))
            .map(({ address }) => address)
        ),
      rememberAddress: (key, address) => remembered.push({ ...key, address }),
      readOpenPorts: async () => openPorts
    };
    const manager = createSharedServices(access, () => {});
    const tickets = new Map<string, string>();

    const ask: TAsk = async (request) => {
      if (request.type === 'share') {
        const id = randomUUID();

        services.set(id, app);

        return { id };
      }

      if (request.type === 'stop') {
        services.delete(request.serviceId);

        return {};
      }

      if (request.type === 'join') {
        const ticket = tickets.get(request.connectionId);

        return ticket ? { ticket, token: 'host' } : {};
      }

      const host = services.get(request.serviceId);

      if (!host) return { error: 'gone' };

      const id = randomUUID();
      const ticket = randomBytes(32).toString('hex');

      host.tickets.set(id, ticket);
      host.manager
        .join(host.server, {
          serviceId: request.serviceId,
          connectionId: id,
          userId: 7
        })
        .catch(() => {});

      return { id, ticket, token: 'guest' };
    };

    const app = {
      server,
      manager,
      tickets,
      remembered,
      asked,
      askedDirect,
      ask,
      denyDirect: () => {
        isDirectConfirmed = false;
      },
      deny: () => {
        isAllowed = false;
      },
      setOpenPorts: (ports: TSharedServicePort[]) => {
        openPorts = ports;
      },
      share: async (
        offer: Partial<TSharedServiceOffer>,
        isDirectAllowed = false
      ) => {
        manager.openShare(server, [], ask);

        const error = await share?.(
          {
            name: 'Game',
            ports: [],
            allowedUserIds: null,
            ...offer
          },
          isDirectAllowed
        );

        expect(error).toBeNull();

        return [...services.keys()].at(-1)!;
      },
      connect: (
        serviceId: string,
        ports: TSharedServicePort[],
        target: Partial<TDesktopSharedServiceTarget> = {}
      ) =>
        manager.connect(
          server,
          {
            serviceId,
            userId: 1,
            userName: 'Host',
            name: 'Game',
            ports,
            ...target
          },
          ask
        ),
      getAddress: (serviceId: string) =>
        manager
          .getConnections(serverId)
          .find((connection) => connection.serviceId === serviceId)?.address
    };

    cleanups.push(() => manager.closeServer(serverId));

    return app;
  };

  const keep = <T extends { close: () => unknown }>(closable: T) => {
    cleanups.push(() => closable.close());

    return closable;
  };

  const startEcho = async () => {
    const { server, port } = await listen((socket) => {
      socket.pipe(socket);
    });

    keep(server as Server);

    return { protocol: 'tcp' as const, port };
  };

  // the service has the port on 127.0.0.1, so the joining side needs the next address
  const setUp = async (ports: TSharedServicePort[]) => {
    const host = createApp('host');
    const guest = createApp('guest');
    const serviceId = await host.share({ ports });
    const result = await guest.connect(serviceId, ports);

    expect(result).toBe('connected');

    return { host, guest, serviceId, address: guest.getAddress(serviceId)! };
  };

  const dial = async (port: number, host: string) => {
    const socket = connectTcp({ port, host, allowHalfOpen: true });
    const chunks: Buffer[] = [];
    const state = {
      socket,
      isClosed: false,
      hasEnded: false,
      isDone: () => state.isClosed || state.hasEnded,
      size: () => chunks.reduce((total, { length }) => total + length, 0),
      read: () => Buffer.concat(chunks)
    };

    socket.on('data', (data) => chunks.push(data));
    socket.on('end', () => {
      state.hasEnded = true;
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      state.isClosed = true;
    });
    cleanups.push(() => socket.destroy());

    await new Promise((resolve) => socket.once('connect', resolve));

    return state;
  };

  beforeEach(async () => {
    cleanups = [];
    services.clear();
    network = createPeerNetwork();
    relay = await startRelay();
  });

  afterEach(() => {
    for (const cleanup of cleanups.reverse()) cleanup();

    relay.close();
  });

  test('should carry several tcp connections at once, unreadable on the way', async () => {
    const port = await startEcho();
    const { address } = await setUp([port]);
    const text = 'nobody in between can read this';
    const connections = await Promise.all(
      Array.from({ length: 10 }, () => dial(port.port, address))
    );

    connections.forEach(({ socket }, index) =>
      socket.write(`${text} ${index}`)
    );
    await waitFor(() => connections.every(({ size }) => size() > text.length));

    connections.forEach(({ read }, index) =>
      expect(read().toString()).toBe(`${text} ${index}`)
    );
    expect(relay.passed.length).toBeGreaterThan(20);
    expect(Buffer.concat(relay.passed).includes(text)).toBe(false);
  });

  test('should deliver a large transfer that is closed right after it', async () => {
    const data = randomBytes(20 * MB);
    const { server, port } = await listen((socket) => {
      // answers and closes, as a download does
      socket.once('data', () => socket.end(data));
    });

    keep(server as Server);

    const { address } = await setUp([{ protocol: 'tcp', port }]);
    const download = await dial(port, address);

    // slow to take it
    download.socket.write('get');
    download.socket.end();
    download.socket.pause();
    await Bun.sleep(300);
    download.socket.resume();

    await waitFor(() => download.hasEnded);
    expect(download.read().equals(data)).toBe(true);
  }, 30_000);

  test('should hold back a program whose receiver is slow', async () => {
    let sent = 0;
    const { server, port } = await listen((socket) => {
      const write = () => {
        while (socket.write(Buffer.alloc(64 * 1024))) sent += 64 * 1024;
      };

      socket.on('drain', write);
      write();
    });

    keep(server as Server);

    const { address } = await setUp([{ protocol: 'tcp', port }]);
    const { socket } = await dial(port, address);

    let last = -1;

    socket.pause();

    // how long it takes to fill everything on the way depends on the computer
    for (let turn = 0; turn < 20 && sent !== last; turn++) {
      last = sent;
      await Bun.sleep(500);
    }

    expect(sent).toBe(last);
    expect(sent).toBeLessThan(40 * MB);
  }, 15_000);

  test('should keep udp players and the size of their packets apart', async () => {
    const game = keep(await openUdp());
    const sources = new Set<number>();

    game.on('message', (data, from) => {
      sources.add(from.port);
      game.send(data, from.port, from.address);
    });

    const { port } = game.address();
    const { address } = await setUp([{ protocol: 'udp', port }]);
    const players = await Promise.all([openUdp(), openUdp()]);
    const received = players.map((player) => {
      const sizes: number[] = [];

      keep(player).on('message', ({ length }) => sizes.push(length));

      return sizes;
    });

    players[0]!.send(Buffer.alloc(10), port, address);
    players[0]!.send(Buffer.alloc(1_200), port, address);
    players[1]!.send(Buffer.alloc(9_000), port, address);

    await waitFor(() => received[0]!.length === 2 && received[1]!.length === 1);

    expect(received[0]!.sort((a, b) => a - b)).toEqual([10, 1_200]);
    expect(received[1]).toEqual([9_000]);
    expect(sources.size).toBe(2);
  });

  test('should open a bundle on one address and keep it', async () => {
    const tcp = await startEcho();
    const udp = keep(await openUdp());
    const ports = [tcp, { protocol: 'udp' as const, port: udp.address().port }];
    const { guest, host, serviceId, address } = await setUp(ports);

    // 127.0.0.1 has the service itself
    expect(address).toBe('127.0.0.2');

    guest.manager.disconnect('guest', serviceId);
    const again = await host.share({ ports });

    expect(await guest.connect(again, ports)).toBe('connected');
    expect(guest.getAddress(again)).toBe('127.0.0.2');
    expect(guest.remembered).toHaveLength(1);
  });

  test('should keep the address when the service has another port', async () => {
    const [first, second] = [await startEcho(), await startEcho()];
    const { guest, host, serviceId } = await setUp([first]);
    const target = { canUseOtherPorts: true };

    const reconnect = async (
      port: TSharedServicePort,
      options: Partial<TDesktopSharedServiceTarget>
    ) => {
      guest.manager.disconnect('guest', serviceId);

      const id = await host.share({ ports: [port] });

      expect(await guest.connect(id, [port], options)).toBe('connected');

      const [connection] = guest.manager
        .getConnections('guest')
        .filter((entry) => entry.serviceId === id);

      return connection!;
    };

    const { address, ports } = await reconnect(second, target);

    expect({ address, ports }).toEqual({
      address: '127.0.0.2',
      ports: [first]
    });

    // it leads to the new port
    const program = await dial(first.port, address);

    program.socket.write('hello');
    await waitFor(() => program.size() === 5);
    expect(guest.remembered).toHaveLength(1);

    // an older page would show the shared port, so that one is open
    const old = await reconnect(second, {});

    expect(old.ports).toEqual([second]);
  });

  test('should give two hosts of the same game their own addresses', async () => {
    const port = await startEcho();
    const first = createApp('first');
    const second = createApp('second');
    const guest = createApp('guest');
    const firstId = await first.share({ ports: [port] });
    const secondId = await second.share({ ports: [port] });

    await guest.connect(firstId, [port], { userId: 1 });
    await guest.connect(secondId, [port], { userId: 2 });

    const addresses = [guest.getAddress(firstId), guest.getAddress(secondId)];

    expect(new Set(addresses).size).toBe(2);
  });

  test('should say when other programs have the ports everywhere', async () => {
    const { server, port } = await listen(() => {});

    keep(server as Server);

    // each one by itself, windows lets others in next to a program that has them all
    for (const address of ADDRESSES.slice(1)) {
      const other = await listen(() => {}, port, address);

      keep(other.server as Server);
    }

    const host = createApp('host');
    const guest = createApp('guest');
    const ports = [{ protocol: 'tcp' as const, port }];
    const serviceId = await host.share({ ports });

    expect(await guest.connect(serviceId, ports)).toBe('ports-taken');
    expect(guest.manager.getAll()).toEqual([]);
  });

  test('should use the port of the person when the usual one is taken', async () => {
    const usual = await listen(() => {});

    keep(usual.server as Server);

    for (const address of ADDRESSES.slice(1)) {
      const other = await listen(() => {}, usual.port, address);

      keep(other.server as Server);
    }

    const host = createApp('host');
    const guest = createApp('guest');
    const service = {
      userId: 1,
      name: 'Game',
      ports: [{ protocol: 'tcp' as const, port: usual.port }]
    };
    const serviceId = await host.share({ ports: service.ports });
    const result = await guest.connect(serviceId, service.ports, {
      canUseOtherPorts: true
    });
    const [connection] = guest.manager.getConnections('guest');

    expect(result).toBe('connected');
    expect(connection?.ports).toEqual([
      { protocol: 'tcp', port: getOwnPort(service) }
    ]);
  });

  test('should leave localhost to a program that has the port already', async () => {
    const host = createApp('host');
    const guest = createApp('guest');
    const { server, port } = await listen(() => {});
    const ports = [{ protocol: 'tcp' as const, port }];

    // free again, so that only the list of open ports can keep the app away from it
    await new Promise((resolve) => (server as Server).close(resolve));
    guest.setOpenPorts(ports);

    const serviceId = await host.share({ ports });

    expect(await guest.connect(serviceId, ports)).toBe('connected');
    expect(guest.getAddress(serviceId)).toBe('127.0.0.2');
  });

  test('should never reach a port that was not approved', async () => {
    let reached = 0;
    const { server, port } = await listen(() => {
      reached++;
    });

    keep(server as Server);

    const approved = await startEcho();
    const host = createApp('host');
    const guest = createApp('guest');
    const serviceId = await host.share({ ports: [approved] });

    // a guest that asks for something else than what is shared
    await guest.connect(serviceId, [{ protocol: 'tcp', port }]);

    const program = await dial(port, guest.getAddress(serviceId)!);

    program.socket.write('hello');
    await waitFor(program.isDone);

    expect(program.size()).toBe(0);
    expect(reached).toBe(0);
  });

  test('should not open anything without the consent', async () => {
    const port = await startEcho();
    const host = createApp('host');
    const guest = createApp('guest');
    const serviceId = await host.share({ ports: [port] });

    guest.deny();

    expect(await guest.connect(serviceId, [port])).toBe('denied');
    expect(guest.remembered).toEqual([]);
    expect(host.manager.getAll()).toMatchObject([{ connections: 0 }]);
  });

  test('should stop on the server what the app has forgotten', async () => {
    const host = createApp('host');
    const port = await startEcho();
    const serviceId = await host.share({ ports: [port] });

    await host.manager.sync(host.server, [serviceId], undefined, host.ask);
    expect(services.has(serviceId)).toBe(true);

    // as after the page was loaded again
    host.manager.closeServer('host');
    await host.manager.sync(host.server, [serviceId], undefined, host.ask);
    expect(services.has(serviceId)).toBe(false);
  });

  test('should stop sharing some time after the game was closed', async () => {
    const host = createApp('host');
    const port = { protocol: 'tcp' as const, port: 25565 };
    const pass = async (ms: number) => {
      for (let passed = 0; passed < ms; passed += WATCH_INTERVAL_MS) {
        jest.advanceTimersByTime(WATCH_INTERVAL_MS);

        for (let turn = 0; turn < 5; turn++) await Promise.resolve();
      }
    };

    jest.useFakeTimers();

    try {
      const neverSeen = await host.share({ ports: [port] });

      await pass(CLOSED_AFTER_MS * 3);
      expect(services.has(neverSeen)).toBe(true);

      host.setOpenPorts([port]);
      await pass(WATCH_INTERVAL_MS);
      host.setOpenPorts([]);
      // a restart of the game in between
      await pass(CLOSED_AFTER_MS / 2);
      expect(services.has(neverSeen)).toBe(true);

      await pass(CLOSED_AFTER_MS);
      expect(services.has(neverSeen)).toBe(false);
      expect(host.manager.getAll()).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  test('should ignore somebody who joins a service that is not shared here', async () => {
    const host = createApp('host');

    await host.manager.join(host.server, {
      serviceId: randomUUID(),
      connectionId: randomUUID()
    });

    expect(host.manager.getAll()).toEqual([]);
  });

  test('should end when a message was changed on the way', async () => {
    const port = await startEcho();
    const { guest, address } = await setUp([port]);
    const program = await dial(port.port, address);

    relay.setChange((message) => {
      const changed = Buffer.from(message);

      changed[0]! ^= 1;

      return changed;
    });
    program.socket.write('hello');

    await waitFor(() => guest.manager.getAll().length === 0);
    await waitFor(program.isDone);
    expect(program.size()).toBe(0);
  });

  const endings: [
    string,
    (setup: Awaited<ReturnType<typeof setUp>>) => unknown
  ][] = [
    [
      'the host stops it',
      ({ host, serviceId }) => host.manager.stop('host', serviceId)
    ],
    [
      'the guest disconnects',
      ({ guest, serviceId }) => guest.manager.disconnect('guest', serviceId)
    ],
    ['the host signs out', ({ host }) => host.manager.closeServer('host')],
    ['the guest signs out', ({ guest }) => guest.manager.closeServer('guest')],
    [
      'the server does not know it anymore',
      ({ host }) => host.manager.sync(host.server, [], undefined, host.ask)
    ],
    ['the server ends the connection', () => relay.dropAll()]
  ];

  for (const [name, end] of endings) {
    test(`should close every port and connection when ${name}`, async () => {
      const port = await startEcho();
      const setup = await setUp([port]);
      const { host, guest, address } = setup;
      const program = await dial(port.port, address);

      await end(setup);
      await waitFor(
        () =>
          program.isDone() &&
          guest.manager.getAll().length === 0 &&
          host.manager.getAll().every(({ connections }) => connections === 0)
      );

      // the port is free again
      const { server } = await listen(() => {}, port.port, address);

      server.close();
    });
  }

  describe('direct connections', () => {
    const DIRECT = { stunServer: 'stun:stun.example.com' };

    const setUpDirect = async (
      ports: TSharedServicePort[],
      isDirectWanted = true
    ) => {
      const host = createApp('host');
      const guest = createApp('guest');
      const serviceId = await host.share({ ports }, true);
      const allow = async (direct: typeof DIRECT | undefined) => {
        await host.manager.sync(host.server, [serviceId], direct, host.ask);
        await guest.manager.sync(guest.server, [], direct, guest.ask);
      };

      await allow(DIRECT);

      const result = await guest.connect(serviceId, ports, { isDirectWanted });

      expect(result).toBe('connected');

      const getStatus = () => {
        const [connection] = guest.manager.getConnections('guest');

        return connection?.direct?.status;
      };
      const getDirectUserIds = () => {
        const [service] = host.manager.getOwn('host');

        return service?.directUserIds;
      };
      const waitForStatus = (status: string) =>
        waitFor(() => getStatus() === status);
      const address = guest.getAddress(serviceId)!;

      return {
        host,
        guest,
        serviceId,
        address,
        allow,
        getStatus,
        getDirectUserIds,
        waitForStatus
      };
    };

    test('should leave the server once both want it', async () => {
      const port = await startEcho();
      const { address, waitForStatus, getDirectUserIds } = await setUpDirect([
        port
      ]);

      await waitForStatus('active');
      await waitFor(() => getDirectUserIds()?.[0] === 7);

      const program = await dial(port.port, address);
      const passed = relay.passed.length;

      program.socket.write('hello');
      await waitFor(() => program.size() === 5);

      expect(relay.passed.length).toBe(passed);
      expect(network.stunServers).toEqual([
        DIRECT.stunServer,
        DIRECT.stunServer
      ]);
    });

    test('should not tell anything about the way before both want it', async () => {
      const port = await startEcho();
      const { guest, serviceId, getStatus } = await setUpDirect([port]);
      const host = services.get(serviceId)!;

      await host.manager.setDirect(host.server, serviceId, false);
      guest.manager.disconnect('guest', serviceId);
      network.stunServers.length = 0;
      await guest.connect(serviceId, [port], { isDirectWanted: true });
      await Bun.sleep(100);

      expect(getStatus()).toBe('off');
      expect(network.stunServers).toEqual([]);
    });

    for (const [name, change] of [
      ['is lost', () => network.loseAll()],
      [
        'is turned off by the host',
        ({ host, serviceId }) =>
          host.manager.setDirect(host.server, serviceId, false)
      ],
      [
        'is turned off by the guest',
        ({ guest, serviceId }) =>
          guest.manager.setDirect(guest.server, serviceId, false)
      ],
      ['is no longer allowed by the server', ({ allow }) => allow(undefined)]
    ] as [
      string,
      (setup: Awaited<ReturnType<typeof setUpDirect>>) => unknown
    ][]) {
      test(`should keep a transfer complete when the direct way ${name}`, async () => {
        const data = randomBytes(12 * MB);
        const { server, port } = await listen((socket) => {
          socket.pipe(socket);
        });

        keep(server as Server);

        const setup = await setUpDirect([{ protocol: 'tcp', port }]);

        await setup.waitForStatus('active');

        const program = await dial(port, setup.address);
        const passed = relay.passed.length;

        // both directions are busy while it changes
        program.socket.write(data);
        await waitFor(() => program.size() > 2 * MB);
        await change(setup);
        await waitFor(() => program.size() >= data.length);

        expect(program.read().equals(data)).toBe(true);
        expect(program.isClosed).toBe(false);
        expect(relay.passed.length).toBeGreaterThan(passed);
        expect(setup.getStatus()).not.toBe('active');
      }, 20_000);
    }

    test('should change over in the middle of a transfer', async () => {
      const data = randomBytes(12 * MB);
      const port = await startEcho();
      const setup = await setUpDirect([port]);
      const { guest, serviceId, waitForStatus } = setup;

      await waitForStatus('active');
      await guest.manager.setDirect(guest.server, serviceId, false);

      const program = await dial(port.port, setup.address);

      program.socket.write(data.subarray(0, MB));
      await Bun.sleep(COOLDOWN_MS);
      program.socket.write(data.subarray(MB));
      await guest.manager.setDirect(guest.server, serviceId, true);
      await waitForStatus('active');
      await waitFor(() => program.size() >= data.length);

      expect(program.read().equals(data)).toBe(true);
    }, 20_000);

    test('should send udp packets so that a late one is dropped', async () => {
      const game = keep(await openUdp());

      game.on('message', (data, from) =>
        game.send(data, from.port, from.address)
      );

      const { port } = game.address();
      const { address, waitForStatus } = await setUpDirect([
        { protocol: 'udp', port }
      ]);
      const player = keep(await openUdp());
      let received = 0;

      player.on('message', () => received++);
      await waitForStatus('active');
      player.send('first', port, address);
      await waitFor(() => received === 1);
      await Bun.sleep(1_100);

      const datagrams = network.getDatagrams();

      player.send('second', port, address);
      await waitFor(() => received === 2);
      expect(network.getDatagrams()).toBeGreaterThanOrEqual(datagrams + 2);
    });

    test('should stay with the server while there is no way', async () => {
      const port = await startEcho();

      network.block();

      const { address, getStatus } = await setUpDirect([port]);
      const program = await dial(port.port, address);

      program.socket.write('hello');
      await waitFor(() => program.size() === 5);
      expect(getStatus()).toBe('connecting');
    });

    test('should ask before it connects directly', async () => {
      const port = await startEcho();
      const { host, guest, serviceId, getStatus } = await setUpDirect([port]);
      const turnOn = () =>
        guest.manager.setDirect(guest.server, serviceId, true);

      expect(guest.askedDirect).toEqual(['guest']);
      await guest.manager.setDirect(guest.server, serviceId, false);
      guest.denyDirect();
      expect(await turnOn()).toBe(false);
      expect(getStatus()).toBe('off');

      // nobody is asked when the server does not allow it
      await guest.manager.sync(guest.server, [], undefined, guest.ask);
      expect(await turnOn()).toBe(false);
      expect(guest.askedDirect).toHaveLength(2);

      // another server cannot change it
      expect(await host.manager.setDirect(guest.server, serviceId, true)).toBe(
        false
      );
    });

    test('should change over for everyone when the host wants it', async () => {
      const port = await startEcho();
      const setup = await setUpDirect([port], false);
      const { host, guest, serviceId, getStatus, waitForStatus } = setup;
      const setDirect = (isOn: boolean) =>
        host.manager.setDirect(host.server, serviceId, isOn);

      await waitFor(() => {
        const [connection] = guest.manager.getConnections('guest');

        return !!connection?.direct?.isOtherWilling;
      });
      // allowing it alone changes nothing
      expect(getStatus()).toBe('off');
      expect(guest.askedDirect).toEqual([]);

      await setDirect(true);
      await waitForStatus('active');
      expect(guest.askedDirect).toEqual(['guest']);

      await setDirect(false);
      await waitForStatus('off');
      await setDirect(true);
      await waitForStatus('active');
    }, 20_000);

    test('should stay with the server when the guest refuses, and ask once', async () => {
      const port = await startEcho();
      const setup = await setUpDirect([port], false);
      const { host, guest, serviceId, getStatus } = setup;

      guest.denyDirect();
      await waitFor(() => {
        const [connection] = guest.manager.getConnections('guest');

        return !!connection?.direct?.isOtherWilling;
      });

      for (let turn = 0; turn < 3; turn++) {
        await host.manager.setDirect(host.server, serviceId, true);
        await Bun.sleep(50);
      }

      expect(guest.askedDirect).toEqual(['guest']);
      expect(getStatus()).toBe('off');
      expect(network.stunServers).toEqual([]);
    });

    test('should end with the consent', async () => {
      const port = await startEcho();
      const { host, waitForStatus } = await setUpDirect([port]);

      await waitForStatus('active');
      host.manager.revokeServer('host');
      await waitForStatus('off');
      expect(host.manager.getOwn('host')).toMatchObject([
        { isDirectAllowed: false, directUserIds: [] }
      ]);
    });

    test('should end when the server ends the connection', async () => {
      const port = await startEcho();
      const { guest, address, waitForStatus } = await setUpDirect([port]);

      await waitForStatus('active');

      const program = await dial(port.port, address);

      relay.dropAll();
      await waitFor(program.isDone);
      expect(guest.manager.getAll()).toEqual([]);
    });

    test('should measure the ping', async () => {
      const port = await startEcho();
      const { guest, waitForStatus } = await setUpDirect([port]);

      await waitForStatus('active');
      await waitFor(() => {
        const [connection] = guest.manager.getConnections('guest');

        return connection?.pingMs !== undefined;
      });
    });
  });

  test('should list a minecraft world on this computer', async () => {
    const game = keep(await openUdp());
    const messages: string[] = [];
    const world = {
      name: 'Our [AD]1[/AD] world',
      game: 'Minecraft',
      ports: [{ protocol: 'tcp' as const, port: 25565 }],
      address: '127.0.0.2'
    };

    game.on('message', (data, { address }) =>
      messages.push(`${address} ${data}`)
    );

    const { port } = game.address();

    announceLanWorld({ ...world, game: 'Terraria' }, port)();

    const stop = announceLanWorld(world, port);

    await waitFor(() => messages.length === 2);
    stop();
    expect(new Set(messages)).toEqual(
      new Set(['127.0.0.2 [MOTD]Our  AD 1 /AD  world[/MOTD][AD]25565[/AD]'])
    );
    await Bun.sleep(1_600);
    expect(messages).toHaveLength(2);
  });

  test('should use new keys every time and refuse another version', () => {
    const [id, other] = [randomUUID(), randomUUID()];
    const host = createKeyExchange('host', id, other);
    const guest = createKeyExchange('guest', id, other);

    expect(host.hello.equals(createKeyExchange('host', id, other).hello)).toBe(
      false
    );

    const ofHost = host.finish(guest.hello);
    const ofGuest = guest.finish(host.hello);
    const message = Buffer.from('hello');
    const first = ofHost.stream.seal(0, message);
    const second = ofHost.stream.seal(1, message);

    expect(first.equals(second)).toBe(false);
    expect(first.equals(ofHost.datagram.seal(0, message))).toBe(false);
    expect(ofGuest.stream.open(1, second).equals(message)).toBe(true);
    // replayed or out of order
    expect(() => ofGuest.stream.open(0, second)).toThrow();
    // from the other way
    expect(() => ofGuest.datagram.open(0, first)).toThrow();

    const changed = Buffer.from(guest.hello);

    changed[0] = 2;
    expect(() => host.finish(changed)).toThrow('Unknown key exchange');
    // a key that would make the secret predictable
    expect(() =>
      host.finish(Buffer.concat([Buffer.from([1]), Buffer.alloc(32)]))
    ).toThrow();
  });
});
