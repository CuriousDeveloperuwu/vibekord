import {
  isPluginTunnelPath,
  keepWebSocketAlive,
  PLUGIN_TUNNEL_HANDSHAKE_TIMEOUT_MS,
  PLUGIN_TUNNEL_MAX_MESSAGE_BYTES,
  PLUGIN_TUNNEL_PATH,
  PLUGIN_TUNNEL_PATH_HEADER,
  relayWebSockets,
  UploadHeaders
} from '@sharkord/shared';
import {
  createServer,
  STATUS_CODES,
  type IncomingMessage,
  type Server
} from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { isPortAnswering } from './tunnel-ports';

const MAX_CONNECTIONS = 64;
const GOING_AWAY = 1001;
// the server checks the access before it starts its own handshake with the service
const SERVER_TIMEOUT_MS = PLUGIN_TUNNEL_HANDSHAKE_TIMEOUT_MS * 2;
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const NO_IPV6_ERRORS = ['EADDRNOTAVAIL', 'EAFNOSUPPORT', 'EINVAL'];

type TTunnelTicket = { ticket: string; token: string };

type TTunnelListenerOptions = {
  port: number;
  serverUrl: string;
  requestTicket: () => Promise<TTunnelTicket | null>;
  onChange: () => void;
};

type TTunnelListener = {
  close: () => void;
  getConnectionCount: () => number;
  /** the last connection did not reach the service */
  hasFailed: () => boolean;
};

const socketOptions = {
  maxPayload: PLUGIN_TUNNEL_MAX_MESSAGE_BYTES,
  perMessageDeflate: false
};

const getTunnelUrl = (serverUrl: string) => {
  const url = new URL(PLUGIN_TUNNEL_PATH, new URL(serverUrl).origin);

  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

  return url;
};

// a website can point a name of its own at this computer, but not send another host
const isAllowedHost = (host: string | undefined, port: number) =>
  LOOPBACK_HOSTS.some((name) => host?.toLowerCase() === `${name}:${port}`);

// browsers always name the page. programs usually send nothing. `null` can be any page
const isAllowedOrigin = (origin: string | undefined) => {
  if (origin === undefined) return true;
  if (!URL.canParse(origin)) return false;

  return LOOPBACK_HOSTS.includes(new URL(origin).hostname);
};

const refuse = (socket: Duplex, status: number) => {
  if (socket.destroyed) return;

  socket.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
  );
};

const getProtocols = (req: IncomingMessage) =>
  (req.headers['sec-websocket-protocol'] ?? '')
    .split(',')
    .map((protocol) => protocol.trim())
    .filter(Boolean);

/** resolves with false when the port is taken, or when there is no such address */
const listenOn = (server: Server, port: number, host: string) =>
  new Promise<'listening' | 'taken' | 'no-address'>((resolve, reject) => {
    const handleError = (error: NodeJS.ErrnoException) => {
      const { code = '' } = error;

      if (code === 'EADDRINUSE' || code === 'EACCES') resolve('taken');
      else if (NO_IPV6_ERRORS.includes(code)) resolve('no-address');
      else reject(error);
    };

    server.once('error', handleError);
    server.listen({ port, host, exclusive: true }, () => {
      server.off('error', handleError);
      resolve('listening');
    });
  });

/** resolves with nothing when another program has the port */
const createTunnelListener = async ({
  port,
  serverUrl,
  requestTicket,
  onChange
}: TTunnelListenerOptions): Promise<TTunnelListener | undefined> => {
  const url = getTunnelUrl(serverUrl);
  const chosenProtocols = new WeakMap<IncomingMessage, string>();
  const connections = new Set<() => void>();
  let isClosed = false;
  let failed = false;
  let open = 0;

  const localServer = new WebSocketServer({
    ...socketOptions,
    noServer: true,
    // answered by the service already
    handleProtocols: (_offered, req) => chosenProtocols.get(req) || false
  });

  const setFailed = (value: boolean) => {
    if (failed === value || isClosed) return;

    failed = value;
    onChange();
  };

  const handleUpgrade = async (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ) => {
    const { host, origin } = req.headers;
    const servicePath = req.url ?? '';

    socket.on('error', () => socket.destroy());

    if (!isAllowedHost(host, port) || !isAllowedOrigin(origin)) {
      refuse(socket, 403);

      return;
    }

    if (!isPluginTunnelPath(servicePath)) {
      refuse(socket, 400);

      return;
    }

    if (isClosed || connections.size >= MAX_CONNECTIONS) {
      refuse(socket, 503);

      return;
    }

    const sockets: { local?: WebSocket; remote?: WebSocket } = {};

    const end = () => {
      if (sockets.local) {
        sockets.local.close(GOING_AWAY);
        sockets.remote?.close(GOING_AWAY);

        return;
      }

      sockets.remote?.terminate();
      socket.destroy();
    };

    connections.add(end);

    socket.once('close', () => {
      connections.delete(end);

      if (sockets.local) {
        open--;
        if (!isClosed) onChange();
      } else {
        sockets.remote?.terminate();
      }
    });

    const access = await requestTicket();

    if (socket.destroyed) return;

    if (!access) {
      setFailed(true);
      refuse(socket, 503);

      return;
    }

    const server = new WebSocket(url, getProtocols(req), {
      ...socketOptions,
      followRedirects: false,
      handshakeTimeout: SERVER_TIMEOUT_MS,
      headers: {
        Authorization: `Bearer ${access.ticket}`,
        [UploadHeaders.TOKEN]: access.token,
        [PLUGIN_TUNNEL_PATH_HEADER]: servicePath
      }
    });

    sockets.remote = server;

    const fail = () => {
      if (sockets.local || socket.destroyed) return;

      setFailed(true);
      refuse(socket, 502);
    };

    server.on('error', fail);
    server.on('close', fail);

    server.on('open', () => {
      if (socket.destroyed) {
        server.terminate();

        return;
      }

      // the service can speak first, that has to wait for the program
      server.pause();
      chosenProtocols.set(req, server.protocol);

      localServer.handleUpgrade(req, socket, head, (ws) => {
        sockets.local = ws;
        open++;
        failed = false;

        ws.on('error', () => {});
        relayWebSockets(ws, server);
        keepWebSocketAlive(server);
        server.resume();
        onChange();
      });
    });
  };

  const createLoopbackServer = () => {
    const server = createServer((_req, res) => {
      res.writeHead(426, { Connection: 'close' });
      res.end();
    });

    // a program that tries wss:// first sends something that is not http. ending it at
    // once makes the program go on to ws:// instead of waiting
    server.on('clientError', (_error, socket) => socket.destroy());
    server.on('upgrade', (req, socket, head) => {
      handleUpgrade(req, socket, head).catch(() => refuse(socket, 502));
    });

    return server;
  };

  if (await isPortAnswering(port)) return undefined;

  const servers = [createLoopbackServer(), createLoopbackServer()];
  const [ipv4, ipv6] = servers;

  const closeServers = () => {
    for (const server of servers) {
      server.close();
      server.closeAllConnections();
    }
  };

  // localhost can mean either address, so a port only counts when both are free
  if ((await listenOn(ipv4!, port, '127.0.0.1')) !== 'listening') {
    return undefined;
  }

  if ((await listenOn(ipv6!, port, '::1')) === 'taken') {
    closeServers();

    return undefined;
  }

  return {
    close: () => {
      isClosed = true;
      closeServers();

      for (const end of [...connections]) end();
    },
    getConnectionCount: () => open,
    hasFailed: () => failed
  };
};

export { createTunnelListener };
export type { TTunnelListener, TTunnelTicket };
