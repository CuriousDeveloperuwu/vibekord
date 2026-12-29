import z from 'zod';

/** where the desktop app connects to on the server, next to the tRPC socket */
export const PLUGIN_TUNNEL_PATH = '/plugin-tunnel';

/** the path and query the local program asked for, handed on to the service */
export const PLUGIN_TUNNEL_PATH_HEADER = 'x-vibekord-tunnel-path';

export const PLUGIN_TUNNEL_MAX_PATH_LENGTH = 4_096;
export const PLUGIN_TUNNEL_MAX_MESSAGE_BYTES = 16 * 1024 * 1024;
export const PLUGIN_TUNNEL_MAX_TARGETS = 32;
export const PLUGIN_TUNNEL_MIN_PORT = 1_024;
export const PLUGIN_TUNNEL_MAX_PORT = 65_535;
export const PLUGIN_TUNNEL_HANDSHAKE_TIMEOUT_MS = 10_000;

const TARGET =
  /^(?:\[[0-9a-f:]+\]|[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?):(\d{1,5})$/;

const isTunnelTarget = (target: string) => {
  const [, port] = TARGET.exec(target) ?? [];

  if (!port) return false;

  return Number(port) >= 1 && Number(port) <= PLUGIN_TUNNEL_MAX_PORT;
};

/** internal services by `host:port`, as the server reaches them */
export const zPluginTunnelTargets = z
  .array(
    z
      .string()
      .max(260)
      .refine(isTunnelTarget, 'A tunnel target must be host:port in lower case')
  )
  .min(1)
  .max(PLUGIN_TUNNEL_MAX_TARGETS)
  .refine(
    (targets) => new Set(targets).size === targets.length,
    'Tunnel targets must be unique'
  );

export const zPluginTunnelId = z.string().min(1).max(100);

const zTunnelPort = z
  .number()
  .int()
  .min(PLUGIN_TUNNEL_MIN_PORT)
  .max(PLUGIN_TUNNEL_MAX_PORT);

export const zPluginTunnelInfo = z.object({
  id: zPluginTunnelId,
  name: z.string().min(1).max(100),
  preferredPort: zTunnelPort.optional()
});

/** what a client learns about a tunnel it may use. never where it leads */
export type TPluginTunnelInfo = z.infer<typeof zPluginTunnelInfo>;

export type TPluginTunnelCloseEvent = {
  pluginId: string;
  tunnelId: string;
};

/**
 * Whether `path` can be appended to `ws://host:port` without changing either. It
 * has to be appended as text: resolved as a relative url, `//other-host/` would
 * become a new address.
 */
export const isPluginTunnelPath = (path: string) =>
  path.length <= PLUGIN_TUNNEL_MAX_PATH_LENGTH &&
  /^\/[\x21\x22\x24-\x7e]*$/.test(path);
