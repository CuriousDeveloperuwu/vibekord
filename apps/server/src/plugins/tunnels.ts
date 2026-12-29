import type {
  TPluginTunnel,
  TPluginTunnelOptions,
  TPluginTunnels
} from '@sharkord/plugin-sdk';
import {
  getErrorMessage,
  Permission,
  ServerEvents,
  zPluginTunnelInfo,
  type TPluginTunnelInfo
} from '@sharkord/shared';
import { userCan } from '../db/queries/roles';
import { invariant } from '../utils/invariant';
import { pubsub } from '../utils/pubsub';
import { withTimeout } from './execution-timeout';
import type { ScopedLogger } from './plugin-logger';
import { closeTunnelConnections } from './tunnel-connections';
import { getApprovedTunnelTargets } from './tunnel-targets';

const ACCESS_TIMEOUT_MS = 5_000;

type TTunnelsDependencies = {
  pluginId: string;
  logger: ScopedLogger;
  // what the manifest asks for
  targets: string[];
};

type TOpenTunnel = {
  info: TPluginTunnelInfo;
  target: string;
  canConnect: TPluginTunnelOptions['canConnect'];
  // who may have a port open for it, so they learn when it ends
  userIds: Set<number>;
};

// `host:port` as in the manifest. the url parser leaves out the default port
const parseTarget = (target: string) => {
  const url = URL.canParse(target) ? new URL(target) : undefined;

  if (
    !url ||
    url.protocol !== 'ws:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('A tunnel target must look like ws://host:port.');
  }

  return `${url.hostname}:${url.port || 80}`;
};

class PluginTunnels {
  private readonly tunnels = new Map<string, TOpenTunnel>();
  private unloaded = false;

  constructor(private readonly deps: TTunnelsDependencies) {}

  public readonly api: TPluginTunnels = {
    create: (options) => this.create(options)
  };

  private create = (options: TPluginTunnelOptions): TPluginTunnel => {
    const { canConnect } = options;
    const { data: info, error } = zPluginTunnelInfo.safeParse(options);

    if (this.unloaded) throw new Error('The plugin is no longer active.');
    if (!info) throw new Error(`Invalid tunnel: ${getErrorMessage(error)}`);

    if (typeof canConnect !== 'function') {
      throw new Error('A tunnel needs canConnect.');
    }

    if (this.tunnels.has(info.id)) {
      throw new Error(`Tunnel '${info.id}' already exists.`);
    }

    const target = parseTarget(options.target);

    if (!this.deps.targets.includes(target)) {
      throw new Error(
        `'${target}' is not listed under 'tunnels' in the manifest.`
      );
    }

    const tunnel = { info, target, canConnect, userIds: new Set<number>() };

    this.tunnels.set(info.id, tunnel);

    return {
      id: info.id,
      disconnect: (userId) => {
        if (this.tunnels.get(info.id) !== tunnel) return;

        this.endFor(tunnel, [userId]);
      },
      close: () => {
        if (this.tunnels.get(info.id) !== tunnel) return;

        this.tunnels.delete(info.id);
        this.endFor(tunnel, [...tunnel.userIds]);
      }
    };
  };

  private endFor = (tunnel: TOpenTunnel, userIds: number[]) => {
    const { pluginId } = this.deps;
    const { id: tunnelId } = tunnel.info;

    for (const userId of userIds) tunnel.userIds.delete(userId);

    closeTunnelConnections(
      (connection) =>
        connection.pluginId === pluginId &&
        connection.tunnelId === tunnelId &&
        userIds.includes(connection.userId),
      'Access ended'
    );

    pubsub.publishFor(userIds, ServerEvents.PLUGIN_TUNNEL_CLOSE, {
      pluginId,
      tunnelId
    });
  };

  private isApproved = (target: string) =>
    getApprovedTunnelTargets(this.deps.pluginId)?.includes(target) ?? false;

  private canUse = async (tunnel: TOpenTunnel, userId: number) => {
    try {
      const allowed = await withTimeout(
        Promise.resolve().then(() => tunnel.canConnect({ userId })),
        ACCESS_TIMEOUT_MS,
        `canConnect took longer than ${ACCESS_TIMEOUT_MS}ms`
      );

      return allowed === true;
    } catch (error) {
      this.deps.logger.error(
        `Tunnel '${tunnel.info.id}' canConnect failed:`,
        getErrorMessage(error)
      );

      return false;
    }
  };

  /** throws unless the user may connect right now */
  public open = async (tunnelId: string, userId: number) => {
    const tunnel = this.tunnels.get(tunnelId);
    const allowed = !!tunnel && (await this.canUse(tunnel, userId));

    // the same answer for both, so nobody can look for services they may not use.
    // checked after the plugin answered, it can close the tunnel meanwhile
    invariant(tunnel && allowed && this.tunnels.get(tunnelId) === tunnel, {
      code: 'NOT_FOUND',
      message: 'This service is not available to you.'
    });

    invariant(this.isApproved(tunnel.target), {
      code: 'PRECONDITION_FAILED',
      message: 'The server owner has not approved this service yet.'
    });

    tunnel.userIds.add(userId);

    return { info: tunnel.info, target: tunnel.target };
  };

  /** the tunnels stay, but nobody reaches a service without an approval */
  public closeUnapproved = () => {
    for (const tunnel of this.tunnels.values()) {
      if (this.isApproved(tunnel.target)) continue;

      this.endFor(tunnel, [...tunnel.userIds]);
    }
  };

  public unload = () => {
    this.unloaded = true;

    const tunnels = [...this.tunnels.values()];

    this.tunnels.clear();

    for (const tunnel of tunnels) this.endFor(tunnel, [...tunnel.userIds]);
  };
}

// the upgrade handler must not depend on the plugin manager, like the rooms
const activeTunnels = new Map<string, PluginTunnels>();

const unloadPluginTunnels = (pluginId: string) => {
  activeTunnels.get(pluginId)?.unload();
  activeTunnels.delete(pluginId);
};

const setPluginTunnels = (pluginId: string, tunnels: PluginTunnels) => {
  unloadPluginTunnels(pluginId);
  activeTunnels.set(pluginId, tunnels);
};

const closeUnapprovedTunnels = (pluginId: string) => {
  activeTunnels.get(pluginId)?.closeUnapproved();
};

/** every check a user has to pass, for the port and again for each connection */
const openPluginTunnel = async (
  pluginId: string,
  tunnelId: string,
  userId: number
) => {
  invariant(await userCan(userId, Permission.USE_PLUGINS), {
    code: 'FORBIDDEN',
    message: 'Insufficient permissions'
  });

  const tunnels = activeTunnels.get(pluginId);

  invariant(tunnels, {
    code: 'NOT_FOUND',
    message: 'This service is not available to you.'
  });

  return tunnels.open(tunnelId, userId);
};

export {
  closeUnapprovedTunnels,
  openPluginTunnel,
  PluginTunnels,
  setPluginTunnels,
  unloadPluginTunnels
};
