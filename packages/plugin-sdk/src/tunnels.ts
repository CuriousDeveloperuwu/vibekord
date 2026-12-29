export type TPluginTunnelOptions = {
  /**
   * Names the service, unique within this plugin. The desktop app remembers the
   * local port by it, so keep it the same for the same service, also after a
   * restart of the server.
   */
  id: string;
  /** shown in the desktop app */
  name: string;
  /**
   * The internal address as `ws://host:port`. `host:port` has to be listed under
   * `tunnels` in the manifest and approved by the owner.
   */
  target: string;
  /** the local port to try first, from 1024 on. */
  preferredPort?: number;
  /**
   * Asked for every new connection. Open ones are not checked again, end them with
   * `disconnect` once a user may no longer use the service.
   */
  canConnect: (event: { userId: number }) => boolean | Promise<boolean>;
};

export type TPluginTunnel = {
  readonly id: string;
  /** ends the connections of the user and closes the port on their computer. */
  disconnect: (userId: number) => void;
  /** removes the tunnel and ends all its connections. */
  close: () => void;
};

/** WebSocket services next to the server, for users of the desktop app. */
export type TPluginTunnels = {
  create: (options: TPluginTunnelOptions) => TPluginTunnel;
};
