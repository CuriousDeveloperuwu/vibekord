import {
  isSameSharedServicePort,
  type TDesktopOwnSharedService,
  type TDesktopSharedServiceAnswer,
  type TDesktopSharedServiceConnection,
  type TDesktopSharedServiceRequest,
  type TDesktopSharedServiceResult,
  type TDesktopSharedServiceTarget,
  type TDesktopSharedServiceUser,
  type TSharedServiceJoin,
  type TSharedServiceOffer,
  type TSharedServicePort,
  type TSharedServicesDirect
} from '@sharkord/shared';
import type { TActiveSharedService, TServer } from '../../shared/types';
import { ADDRESSES, LOCALHOST } from './addresses';
import { announceLanWorld } from './announce-lan-world';
import type { TOpenDirectPeer } from './direct-peers';
import { openEncryptedChannel, type TChannel } from './encrypted-channel';
import { getLocalPorts } from './local-ports';
import { createHostLinks, listenOnPorts } from './port-links';

const WATCH_INTERVAL_MS = 15_000;
const CLOSED_AFTER_MS = 60_000;

/** the service of one person, also after they shared it again. with the ports here */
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
    sharedPorts: TSharedServicePort[],
    share: (
      offer: TSharedServiceOffer,
      isDirectAllowed: boolean
    ) => Promise<string | null>
  ) => void;
  closeShareWindow: (serverId: string) => void;
  /** asks once per server */
  confirm: (
    server: TServer,
    target: TDesktopSharedServiceTarget
  ) => Promise<boolean>;
  /** asks once per server, the other person could find out the ip address */
  confirmDirect: (server: TServer) => Promise<boolean>;
  openDirectPeer: TOpenDirectPeer;
  getAddress: (key: TServiceKey) => string | undefined;
  /** the first ones that were open here for a service with this name */
  getPorts: (
    service: Omit<TServiceKey, 'ports'>
  ) => TSharedServicePort[] | undefined;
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
  isDirectAllowed: boolean;
  // with the user who is connected, unknown on older servers
  channels: Map<TChannel, number | undefined>;
  watch: ReturnType<typeof setInterval>;
};

type TConnection = {
  server: TServer;
  isDirectWanted: boolean;
  // asked at most once per connection when the person sharing wants to change over
  isDirectRefused: boolean;
  channel: TChannel;
  serviceId: string;
  name: string;
  address: string;
  ports: TSharedServicePort[];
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
  // of the servers that allow direct connections
  const directOptions = new Map<string, TSharedServicesDirect>();

  const getStunServer = (serverId: string) => {
    const options = directOptions.get(serverId);

    return options?.stunServer || undefined;
  };

  // what the person wants only counts while the server allows it
  const applyDirect = (serverId: string) => {
    const isAllowed = directOptions.has(serverId);

    for (const service of services.values()) {
      if (service.server.id !== serverId) continue;

      for (const channel of service.channels.keys()) {
        channel.direct.setWanted(isAllowed && service.isDirectAllowed);
      }
    }

    for (const { server, channel, isDirectWanted } of connections) {
      if (server.id === serverId) {
        channel.direct.setWanted(isAllowed && isDirectWanted);
      }
    }
  };

  const getGeneration = (serverId: string) => generations.get(serverId) ?? 0;

  const endOwn = (serviceId: string) => {
    const service = services.get(serviceId);

    if (!service) return;

    services.delete(serviceId);
    clearInterval(service.watch);

    for (const channel of [...service.channels.keys()]) channel.close();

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
    isDirectAllowed: boolean,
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
      isDirectAllowed,
      channels: new Map(),
      watch: watchService(server.id, id)
    });
    onChange(server.id);

    return null;
  };

  const openShare = (
    server: TServer,
    users: TDesktopSharedServiceUser[],
    ask: TAsk
  ) => {
    const own = [...services.values()].filter(
      (service) => service.server.id === server.id
    );

    access.openShareWindow(
      server,
      users,
      own.flatMap(({ ports }) => ports),
      (offer, isDirectAllowed) => share(server, offer, isDirectAllowed, ask)
    );
  };

  /** somebody connects to a service that was approved here */
  const join = async (
    server: TServer,
    { serviceId, connectionId, userId }: TSharedServiceJoin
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
      openDirectPeer: access.openDirectPeer,
      getStunServer: () => getStunServer(server.id),
      onRouteChange: () => onChange(server.id),
      onOpen: (channel) => {
        // stopped in the meantime
        if (!services.has(serviceId)) {
          channel.close();

          return () => {};
        }

        const links = createHostLinks(channel, service.ports);

        service.channels.set(channel, userId);
        applyDirect(server.id);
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

  const listenAt = async (
    key: TServiceKey,
    sharedPorts: TSharedServicePort[]
  ) => {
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

      const listener = await listenOnPorts(address, key.ports, sharedPorts);

      if (!listener) continue;

      // one that is taken for the moment does not replace the usual one
      if (!remembered) access.rememberAddress(key, address);

      return { address, listener, ports: key.ports };
    }

    return undefined;
  };

  const listen = async (
    key: Omit<TServiceKey, 'ports'>,
    localPorts: TSharedServicePort[][],
    sharedPorts: TSharedServicePort[]
  ) => {
    for (const ports of localPorts) {
      const local = await listenAt({ ...key, ports }, sharedPorts);

      if (local) return local;
    }

    return undefined;
  };

  /** the person sharing wants to change over, which also needs the consent here */
  const acceptDirect = async (server: TServer, serviceId: string) => {
    const find = () =>
      connections.find(
        (other) =>
          other.server.id === server.id && other.serviceId === serviceId
      );
    const connection = find();

    if (!connection || connection.isDirectWanted) return;
    if (connection.isDirectRefused || !directOptions.has(server.id)) return;

    // also while the question is open
    connection.isDirectRefused = true;

    const isConfirmed = await access.confirmDirect(server);

    if (!isConfirmed || find() !== connection) return;

    connection.isDirectRefused = false;
    connection.isDirectWanted = true;
    applyDirect(server.id);
    onChange(server.id);
  };

  const connectNow = async (
    server: TServer,
    target: TDesktopSharedServiceTarget,
    ask: TAsk
  ): Promise<TDesktopSharedServiceResult> => {
    const { serviceId, userId, name, game, ports } = target;
    const generation = getGeneration(server.id);
    const isCurrent = () => getGeneration(server.id) === generation;

    if (connections.some((other) => other.serviceId === serviceId)) {
      return 'connected';
    }

    const key = { serverId: server.id, userId, name };
    // an older page would show the wrong address
    const possiblePorts = target.canUseOtherPorts
      ? getLocalPorts({ userId, name, game, ports }, access.getPorts(key))
      : [ports];
    const isConfirmed = await access.confirm(server, {
      ...target,
      ports: possiblePorts[0] ?? ports
    });

    if (!isConfirmed || !isCurrent()) return 'denied';

    const isDirectWanted =
      !!target.isDirectWanted &&
      directOptions.has(server.id) &&
      (await access.confirmDirect(server));

    if (!isCurrent()) return 'denied';

    const local = await listen(key, possiblePorts, ports);

    if (!local) return 'ports-taken';

    const { address, listener, ports: localPorts } = local;
    const { id, ticket, token } = await ask({ type: 'connect', serviceId });

    if (!id || !ticket || !token || !isCurrent()) {
      listener.close();

      return 'unreachable';
    }

    let stopAnnouncing = () => {};

    const remove = (connection: TConnection) => {
      stopAnnouncing();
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
        openDirectPeer: access.openDirectPeer,
        getStunServer: () => getStunServer(server.id),
        onRouteChange: () => onChange(server.id),
        onDirectRequest: () => {
          // without an answer everything stays with the server
          acceptDirect(server, serviceId).catch(() => {});
        },
        onOpen: (channel) => {
          // signed out in the meantime
          if (!isCurrent()) {
            channel.close();

            return () => {};
          }

          const connection: TConnection = {
            server,
            isDirectWanted,
            isDirectRefused: false,
            channel,
            serviceId,
            name,
            address,
            ports: localPorts,
            close: () => {
              close();
              channel.close();
            }
          };
          const { receive } = listener.attach(channel);

          close = () => remove(connection);
          connections = [...connections, connection];
          result = 'connected';
          stopAnnouncing = announceLanWorld({
            name,
            game,
            ports: localPorts,
            address
          });
          applyDirect(server.id);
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
      (other) => other.server.id === serverId && other.serviceId === serviceId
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
    direct: TSharedServicesDirect | undefined,
    ask: TAsk
  ) => {
    if (direct) directOptions.set(server.id, direct);
    else directOptions.delete(server.id);

    applyDirect(server.id);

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
      if (connection.server.id === serverId) connection.close();
    }
  };

  /** also ends the consent for direct connections */
  const revokeServer = (serverId: string) => {
    disconnectServer(serverId);

    for (const service of services.values()) {
      if (service.server.id === serverId) service.isDirectAllowed = false;
    }

    applyDirect(serverId);
    onChange(serverId);
  };

  /** resolves with whether it is on */
  const setDirect = async (
    server: TServer,
    serviceId: string,
    isOn: boolean
  ) => {
    if (isOn) {
      const isConfirmed =
        directOptions.has(server.id) && (await access.confirmDirect(server));

      if (!isConfirmed) return false;
    }

    // either side can have ended while the person was asked
    const service = services.get(serviceId);
    const connection = connections.find(
      (other) => other.serviceId === serviceId
    );

    if (service?.server.id === server.id) {
      service.isDirectAllowed = isOn;
    } else if (connection?.server.id === server.id) {
      connection.isDirectWanted = isOn;
    } else return false;

    applyDirect(server.id);

    if (service && isOn) {
      for (const channel of service.channels.keys()) channel.direct.request();
    }

    onChange(server.id);

    return isOn;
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
      .filter(({ server }) => server.id === serverId)
      .map(({ serviceId, address, ports, channel }) => ({
        serviceId,
        address,
        ports,
        direct: channel.direct.getState(),
        pingMs: channel.getPing()
      }));

  const getOwn = (serverId: string): TDesktopOwnSharedService[] =>
    [...services.values()]
      .filter(({ server }) => server.id === serverId)
      .map(({ id, isDirectAllowed, channels }) => ({
        serviceId: id,
        isDirectAllowed,
        directUserIds: [...channels].flatMap(([channel, userId]) => {
          const { status } = channel.direct.getState();

          return status === 'active' && userId ? [userId] : [];
        })
      }));

  const getAll = (): TActiveSharedService[] => [
    ...[...services.values()].map(({ server, id, name, channels }) => ({
      serverId: server.id,
      serviceId: id,
      name,
      isOwn: true,
      connections: channels.size
    })),
    ...connections.map(({ server, serviceId, name, address }) => ({
      serverId: server.id,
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
    setDirect,
    revokeServer,
    closeServer,
    getConnections,
    getOwn,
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
