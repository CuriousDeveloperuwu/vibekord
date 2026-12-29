import type { TDesktopTunnel, TDesktopTunnelRequest } from '@sharkord/shared';
import type { TActiveTunnel, TServer } from '../../shared/types';
import {
  createTunnelListener,
  type TTunnelListener,
  type TTunnelTicket
} from './tunnel-listener';
import { choosePort } from './tunnel-ports';

type TTunnelKey = { serverId: string; pluginId: string; tunnelId: string };

type TTunnelAccess = {
  /** asks once per server */
  confirm: (
    server: TServer,
    request: TDesktopTunnelRequest,
    port: number | undefined
  ) => Promise<boolean>;
  getPort: (key: TTunnelKey) => number | undefined;
  /** every port remembered for another tunnel, of any server */
  getReservedPorts: (key: TTunnelKey) => ReadonlySet<number>;
  rememberPort: (key: TTunnelKey, port: number) => void;
};

type TOpenTunnel = TTunnelKey & {
  request: TDesktopTunnelRequest;
  listener: TTunnelListener;
  port: number;
  usualPort: number | undefined;
};

const isSameTunnel = (a: TTunnelKey, b: TTunnelKey) =>
  a.serverId === b.serverId &&
  a.pluginId === b.pluginId &&
  a.tunnelId === b.tunnelId;

const createTunnels = (
  access: TTunnelAccess,
  onChange: (serverId: string) => void
) => {
  let tunnels: TOpenTunnel[] = [];
  // two services can want the same port at the same moment
  let queue: Promise<unknown> = Promise.resolve();
  // whatever was still being opened when a server's tunnels ended must not open later
  const generations = new Map<string, number>();

  const getGeneration = (serverId: string) => generations.get(serverId) ?? 0;

  const find = (key: TTunnelKey) =>
    tunnels.find((tunnel) => isSameTunnel(tunnel, key));

  const describe = (tunnel: TOpenTunnel): TDesktopTunnel => ({
    pluginId: tunnel.pluginId,
    tunnelId: tunnel.tunnelId,
    port: tunnel.port,
    usualPort: tunnel.usualPort,
    connections: tunnel.listener.getConnectionCount(),
    failed: tunnel.listener.hasFailed()
  });

  const openNow = async (
    server: TServer,
    request: TDesktopTunnelRequest,
    requestTicket: () => Promise<TTunnelTicket | null>
  ) => {
    const { pluginId, tunnelId, preferredPort } = request;
    const key = { serverId: server.id, pluginId, tunnelId };
    const existing = find(key);

    if (existing) return describe(existing);

    const generation = getGeneration(server.id);
    const isCurrent = () => getGeneration(server.id) === generation;
    const isConfirmed = await access.confirm(
      server,
      request,
      access.getPort(key) ?? preferredPort
    );

    if (!isConfirmed || !isCurrent()) return null;

    // read again, the answer to the question can take a while
    const remembered = access.getPort(key);
    const { listener, port } = await choosePort({
      remembered,
      preferred: preferredPort,
      reserved: access.getReservedPorts(key),
      listen: (candidate) =>
        createTunnelListener({
          port: candidate,
          serverUrl: server.url,
          requestTicket,
          onChange: () => onChange(server.id)
        })
    });

    if (!isCurrent()) {
      listener.close();

      return null;
    }

    // a port taken for the moment does not replace the usual one
    if (remembered === undefined) access.rememberPort(key, port);

    const tunnel: TOpenTunnel = {
      ...key,
      request,
      listener,
      port,
      usualPort:
        remembered !== undefined && remembered !== port ? remembered : undefined
    };

    tunnels = [...tunnels, tunnel];
    onChange(server.id);

    return describe(tunnel);
  };

  const open = (...args: Parameters<typeof openNow>) => {
    const result = queue.then(() => openNow(...args));

    queue = result.catch(() => {});

    return result;
  };

  const closeWhere = (
    serverId: string,
    matches: (tunnel: TOpenTunnel) => boolean
  ) => {
    const closing = tunnels.filter(
      (tunnel) => tunnel.serverId === serverId && matches(tunnel)
    );

    if (closing.length === 0) return;

    tunnels = tunnels.filter((tunnel) => !closing.includes(tunnel));

    for (const { listener } of closing) listener.close();

    onChange(serverId);
  };

  const close = (key: TTunnelKey) =>
    closeWhere(key.serverId, (tunnel) => isSameTunnel(tunnel, key));

  const closeServer = (serverId: string) => {
    generations.set(serverId, getGeneration(serverId) + 1);
    closeWhere(serverId, () => true);
  };

  const getOfServer = (serverId: string) =>
    tunnels.filter((tunnel) => tunnel.serverId === serverId).map(describe);

  const getAll = (): TActiveTunnel[] =>
    tunnels.map((tunnel) => ({
      ...describe(tunnel),
      serverId: tunnel.serverId,
      pluginName: tunnel.request.pluginName,
      name: tunnel.request.name
    }));

  return { open, close, closeServer, getOfServer, getAll };
};

export { createTunnels, isSameTunnel };
export type { TTunnelAccess, TTunnelKey };
