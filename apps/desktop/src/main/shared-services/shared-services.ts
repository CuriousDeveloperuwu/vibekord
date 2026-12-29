import {
  isSameSharedServicePort,
  type TDesktopSharedServiceAnswer,
  type TDesktopSharedServiceConnection,
  type TDesktopSharedServiceRequest,
  type TDesktopSharedServiceResult,
  type TDesktopSharedServiceTarget,
  type TDesktopSharedServiceUser,
  type TSharedServiceJoin,
  type TSharedServiceOffer,
  type TSharedServicePort
} from '@sharkord/shared';
import type { TActiveSharedService, TServer } from '../../shared/types';
import { ADDRESSES, LOCALHOST } from './addresses';
import { openEncryptedChannel, type TChannel } from './encrypted-channel';
import { createHostLinks, listenOnPorts } from './port-links';

const WATCH_INTERVAL_MS = 15_000;
const CLOSED_AFTER_MS = 60_000;

/** the service of one person, also after they shared it again */
type TServiceKey = {
  serverId: string;
  userId: number;
  name: string;
  ports: TSharedServicePort[];
};

type TSharedServicesAccess = {
  /** the window of the app, `share` returns what went wrong */
  openShareWindow: (
    server: TServer,
    users: TDesktopSharedServiceUser[],
    share: (offer: TSharedServiceOffer) => Promise<string | null>
  ) => void;
  closeShareWindow: (serverId: string) => void;
  /** asks once per server */
  confirm: (
    server: TServer,
    target: TDesktopSharedServiceTarget
  ) => Promise<boolean>;
  getAddress: (key: TServiceKey) => string | undefined;
  /** remembered for another service that has one of the same ports */
  getReservedAddresses: (key: TServiceKey) => ReadonlySet<string>;
  rememberAddress: (key: TServiceKey, address: string) => void;
  readOpenPorts: () => Promise<TSharedServicePort[]>;
};

type TAsk = (
  request: TDesktopSharedServiceRequest
) => Promise<TDesktopSharedServiceAnswer>;

type TOwnService = {
  server: TServer;
  id: string;
  name: string;
  ports: TSharedServicePort[];
  ask: TAsk;
  channels: Set<TChannel>;
  watch: ReturnType<typeof setInterval>;
};

type TConnection = {
  serverId: string;
  serviceId: string;
  name: string;
  address: string;
  close: () => void;
};

const isSameService = (a: TServiceKey, b: TServiceKey) =>
  a.serverId === b.serverId &&
  a.userId === b.userId &&
  a.name === b.name &&
  a.ports.length === b.ports.length &&
  a.ports.every((port) =>
    b.ports.some((other) => isSameSharedServicePort(port, other))
  );

const createSharedServices = (
  access: TSharedServicesAccess,
  onChange: (serverId: string) => void
) => {
  const services = new Map<string, TOwnService>();
  let connections: TConnection[] = [];
  // two services can want the same address at the same moment
  let queue: Promise<unknown> = Promise.resolve();
  // whatever was still being set up when a server's access ended must not open later
  const generations = new Map<string, number>();

  // the server lists a new service before its answer is here
  const sharing = new Set<string>();

  const getGeneration = (serverId: string) => generations.get(serverId) ?? 0;

  const endOwn = (serviceId: string) => {
    const service = services.get(serviceId);

    if (!service) return;

    services.delete(serviceId);
    clearInterval(service.watch);

    for (const channel of service.channels) channel.close();

    onChange(service.server.id);
  };

  const stop = async (serverId: string, serviceId: string) => {
    const service = services.get(serviceId);

    if (service?.server.id !== serverId) return;

    endOwn(serviceId);
    await service.ask({ type: 'stop', serviceId });
  };

  // a game that was closed must not stay in the list. one that was never seen, such as
  // in a container, is left alone
  const watchService = (serverId: string, id: string) => {
    let lastSeenAt: number | undefined;

    const check = async () => {
      const service = services.get(id);
      const openPorts = await access.readOpenPorts();
      const isOpen = service?.ports.some((port) =>
        openPorts.some((open) => isSameSharedServicePort(open, port))
      );

      if (isOpen) {
        lastSeenAt = Date.now();

        return;
      }

      if (lastSeenAt && Date.now() - lastSeenAt >= CLOSED_AFTER_MS) {
        await stop(serverId, id);
      }
    };

    // the list could not be read, the next try follows soon
    return setInterval(() => check().catch(() => {}), WATCH_INTERVAL_MS);
  };

  const share = async (
    server: TServer,
    offer: TSharedServiceOffer,
    ask: TAsk
  ) => {
    const generation = getGeneration(server.id);

    sharing.add(server.id);

    const { id, error } = await ask({ type: 'share', offer });

    sharing.delete(server.id);

    if (!id) return error ?? '';

    if (getGeneration(server.id) !== generation) {
      await ask({ type: 'stop', serviceId: id });

      return null;
    }

    services.set(id, {
      server,
      id,
      name: offer.name,
      ports: offer.ports,
      ask,
      channels: new Set(),
      watch: watchService(server.id, id)
    });
    onChange(server.id);

    return null;
  };

  const openShare = (
    server: TServer,
    users: TDesktopSharedServiceUser[],
    ask: TAsk
  ) =>
    access.openShareWindow(server, users, (offer) => share(server, offer, ask));

  /** somebody connects to a service that was approved here */
  const join = async (
    server: TServer,
    { serviceId, connectionId }: TSharedServiceJoin
  ) => {
    const service = services.get(serviceId);

    if (service?.server.id !== server.id) return;

    const { ticket, token } = await service.ask({ type: 'join', connectionId });

    if (!ticket || !token) return;

    let close = () => {};

    await openEncryptedChannel({
      serverUrl: server.url,
      ticket,
      token,
      role: 'host',
      serviceId,
      connectionId,
      onOpen: (channel) => {
        // stopped in the meantime
        if (!services.has(serviceId)) {
          channel.close();

          return () => {};
        }

        const links = createHostLinks(channel, service.ports);

        service.channels.add(channel);
        onChange(server.id);
        close = () => {
          links.close();
          service.channels.delete(channel);
          onChange(server.id);
        };

        return links.receive;
      },
      onClose: () => close()
    });
  };

  // windows and macos let a second program listen on localhost while another one has the
  // port on every address, which would take that program's connections away
  const isLocalhostTaken = async (ports: TSharedServicePort[]) => {
    const openPorts = await access.readOpenPorts().catch(() => []);

    return openPorts.some((open) =>
      ports.some((port) => isSameSharedServicePort(open, port))
    );
  };

  const listen = async (key: TServiceKey) => {
    const isTaken = await isLocalhostTaken(key.ports);
    const remembered = access.getAddress(key);
    const reserved = access.getReservedAddresses(key);
    const free = ADDRESSES.filter(
      (address) => address !== remembered && !reserved.has(address)
    );
    const others = ADDRESSES.filter(
      (address) => address !== remembered && reserved.has(address)
    );

    for (const address of [
      ...(remembered ? [remembered] : []),
      ...free,
      ...others
    ]) {
      if (address === LOCALHOST && isTaken) continue;

      const listener = await listenOnPorts(address, key.ports);

      if (!listener) continue;

      // one that is taken for the moment does not replace the usual one
      if (!remembered) access.rememberAddress(key, address);

      return { address, listener };
    }

    return undefined;
  };

  const connectNow = async (
    server: TServer,
    target: TDesktopSharedServiceTarget,
    ask: TAsk
  ): Promise<TDesktopSharedServiceResult> => {
    const { serviceId, userId, name, ports } = target;
    const generation = getGeneration(server.id);
    const isCurrent = () => getGeneration(server.id) === generation;

    if (connections.some((other) => other.serviceId === serviceId)) {
      return 'connected';
    }

    const isConfirmed = await access.confirm(server, target);

    if (!isConfirmed || !isCurrent()) return 'denied';

    const local = await listen({ serverId: server.id, userId, name, ports });

    if (!local) return 'ports-taken';

    const { address, listener } = local;
    const { id, ticket, token } = await ask({ type: 'connect', serviceId });

    if (!id || !ticket || !token || !isCurrent()) {
      listener.close();

      return 'unreachable';
    }

    const remove = (connection: TConnection) => {
      listener.close();

      if (!connections.includes(connection)) return;

      connections = connections.filter((other) => other !== connection);
      onChange(server.id);
    };

    let result: TDesktopSharedServiceResult = 'unreachable';
    let close = () => listener.close();

    try {
      await openEncryptedChannel({
        serverUrl: server.url,
        ticket,
        token,
        role: 'guest',
        serviceId,
        connectionId: id,
        onOpen: (channel) => {
          // signed out in the meantime
          if (!isCurrent()) {
            channel.close();

            return () => {};
          }

          const connection: TConnection = {
            serverId: server.id,
            serviceId,
            name,
            address,
            close: () => {
              close();
              channel.close();
            }
          };
          const { receive } = listener.attach(channel);

          close = () => remove(connection);
          connections = [...connections, connection];
          result = 'connected';
          onChange(server.id);

          return receive;
        },
        onClose: () => close()
      });
    } catch {
      close();
    }

    return result;
  };

  const connect = (...args: Parameters<typeof connectNow>) => {
    const result = queue.then(() => connectNow(...args));

    queue = result.catch(() => {});

    return result;
  };

  const disconnect = (serverId: string, serviceId: string) => {
    const connection = connections.find(
      (other) => other.serverId === serverId && other.serviceId === serviceId
    );

    connection?.close();
  };

  const endOwnWhere = (matches: (service: TOwnService) => boolean) => {
    for (const service of [...services.values()]) {
      if (matches(service)) endOwn(service.id);
    }
  };

  /**
   * Compares with what the server knows from this login. It forgets everything when it
   * restarts, and this app does when the page is loaded again.
   */
  const sync = async (
    server: TServer,
    serviceIds: readonly string[],
    ask: TAsk
  ) => {
    endOwnWhere(
      ({ id, server: { id: serverId } }) =>
        serverId === server.id && !serviceIds.includes(id)
    );

    if (sharing.has(server.id)) return;

    for (const serviceId of serviceIds) {
      if (!services.has(serviceId)) await ask({ type: 'stop', serviceId });
    }
  };

  const disconnectServer = (serverId: string) => {
    generations.set(serverId, getGeneration(serverId) + 1);

    for (const connection of connections) {
      if (connection.serverId === serverId) connection.close();
    }
  };

  const closeServer = (serverId: string) => {
    access.closeShareWindow(serverId);
    disconnectServer(serverId);
    endOwnWhere(({ server }) => server.id === serverId);
  };

  const getConnections = (
    serverId: string
  ): TDesktopSharedServiceConnection[] =>
    connections
      .filter((connection) => connection.serverId === serverId)
      .map(({ serviceId, address }) => ({ serviceId, address }));

  const getAll = (): TActiveSharedService[] => [
    ...[...services.values()].map(({ server, id, name, channels }) => ({
      serverId: server.id,
      serviceId: id,
      name,
      isOwn: true,
      connections: channels.size
    })),
    ...connections.map(({ serverId, serviceId, name, address }) => ({
      serverId,
      serviceId,
      name,
      isOwn: false,
      connections: 1,
      address
    }))
  ];

  /** from the settings of the app, whichever side this computer is on */
  const end = async (serverId: string, serviceId: string) => {
    disconnect(serverId, serviceId);
    await stop(serverId, serviceId);
  };

  return {
    openShare,
    join,
    stop,
    connect,
    disconnect,
    sync,
    end,
    disconnectServer,
    closeServer,
    getConnections,
    getAll
  };
};

export {
  CLOSED_AFTER_MS,
  createSharedServices,
  isSameService,
  WATCH_INTERVAL_MS
};
export type { TAsk, TServiceKey, TSharedServicesAccess };
