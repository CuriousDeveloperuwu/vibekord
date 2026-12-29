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
import { createKeyExchange } from '../encrypted-channel';
import {
  CLOSED_AFTER_MS,
  createSharedServices,
  isSameService,
  WATCH_INTERVAL_MS,
  type TAsk,
  type TServiceKey,
  type TSharedServicesAccess
} from '../shared-services';
import { startRelay, waitFor } from './relay';

const MB = 1024 * 1024;

type TShare = Parameters<TSharedServicesAccess['openShareWindow']>[2];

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
    let openPorts: TSharedServicePort[] = [];

    const access: TSharedServicesAccess = {
      openShareWindow: (_server, _users, next) => {
        share = next;
      },
      closeShareWindow: () => {
        share = undefined;
      },
      confirm: async ({ id }) => {
        asked.push(id);

        return isAllowed;
      },
      getAddress: (key) =>
        remembered.find((entry) => isSameService(entry, key))?.address,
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
        .join(host.server, { serviceId: request.serviceId, connectionId: id })
        .catch(() => {});

      return { id, ticket, token: 'guest' };
    };

    const app = {
      server,
      manager,
      tickets,
      remembered,
      asked,
      ask,
      deny: () => {
        isAllowed = false;
      },
      setOpenPorts: (ports: TSharedServicePort[]) => {
        openPorts = ports;
      },
      share: async (offer: Partial<TSharedServiceOffer>) => {
        manager.openShare(server, [], ask);

        const error = await share?.({
          name: 'Game',
          ports: [],
          allowedUserIds: null,
          ...offer
        });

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

    await host.manager.sync(host.server, [serviceId], host.ask);
    expect(services.has(serviceId)).toBe(true);

    // as after the page was loaded again
    host.manager.closeServer('host');
    await host.manager.sync(host.server, [serviceId], host.ask);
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
      ({ host }) => host.manager.sync(host.server, [], host.ask)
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
    const [first, second] = [ofHost.encrypt(message), ofHost.encrypt(message)];

    expect(first.equals(second)).toBe(false);
    // replayed or out of order
    expect(() => ofGuest.decrypt(second)).toThrow();

    const changed = Buffer.from(guest.hello);

    changed[0] = 2;
    expect(() => host.finish(changed)).toThrow('Unknown key exchange');
    // a key that would make the secret predictable
    expect(() =>
      host.finish(Buffer.concat([Buffer.from([1]), Buffer.alloc(32)]))
    ).toThrow();
  });
});
