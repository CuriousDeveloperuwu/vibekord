import {
  getErrorMessage,
  isPluginTunnelPath,
  keepWebSocketAlive,
  PLUGIN_TUNNEL_HANDSHAKE_TIMEOUT_MS,
  PLUGIN_TUNNEL_MAX_MESSAGE_BYTES,
  PLUGIN_TUNNEL_PATH_HEADER,
  relayWebSockets,
  UploadHeaders
} from '@sharkord/shared';
import { TRPCError } from '@trpc/server';
import { STATUS_CODES, type IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import { getUserByToken } from '../db/queries/users';
import { logger } from '../logger';
import {
  addTunnelConnection,
  consumeTunnelTicket,
  isTunnelLoginActive,
  removeTunnelConnection,
  type TTunnelConnection
} from '../plugins/tunnel-connections';
import { openPluginTunnel } from '../plugins/tunnels';

const POLICY_VIOLATION = 1008;
const MAX_PROTOCOLS = 32;

const socketOptions = {
  maxPayload: PLUGIN_TUNNEL_MAX_MESSAGE_BYTES,
  perMessageDeflate: false
};

const chosenProtocols = new WeakMap<IncomingMessage, string>();

const tunnelServer = new WebSocketServer({
  ...socketOptions,
  noServer: true,
  // the service has answered by now, so the program gets its choice
  handleProtocols: (_offered, req) => chosenProtocols.get(req) || false
});

const refuse = (socket: Duplex, status: number) => {
  if (socket.destroyed || !socket.writable) return;

  socket.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
  );
};

const getHeader = (req: IncomingMessage, name: string) => {
  const value = req.headers[name];

  return typeof value === 'string' ? value : '';
};

const getProtocols = (req: IncomingMessage) =>
  getHeader(req, 'sec-websocket-protocol')
    .split(',')
    .map((protocol) => protocol.trim())
    .filter(Boolean);

const getStatus = (error: unknown) => {
  if (!(error instanceof TRPCError)) return 500;
  if (error.code === 'NOT_FOUND') return 404;

  return 403;
};

// neither the ticket nor the path may end up in the logs or in an error
const pluginTunnelUpgradeHandler = async (
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer
) => {
  const sockets: { service?: WebSocket; client?: WebSocket } = {};
  let ended = false;

  const giveUp = (status: number) => {
    if (ended) return;

    ended = true;
    sockets.service?.terminate();
    refuse(socket, status);
  };

  socket.on('error', () => giveUp(400));

  const [, ticket = ''] =
    /^Bearer ([0-9a-f]{64})$/.exec(getHeader(req, 'authorization')) ?? [];
  const token = getHeader(req, UploadHeaders.TOKEN);
  const path = getHeader(req, PLUGIN_TUNNEL_PATH_HEADER);
  const protocols = getProtocols(req);

  if (!isPluginTunnelPath(path) || protocols.length > MAX_PROTOCOLS) {
    giveUp(400);

    return;
  }

  const details = consumeTunnelTicket(ticket, token);

  if (!details) {
    giveUp(401);

    return;
  }

  const { userId, pluginId, tunnelId } = details;

  // known from here on, so whatever ends the access also ends a connection that is
  // still being set up
  const connection: TTunnelConnection = {
    ...details,
    close: (reason) => {
      if (!sockets.client) {
        giveUp(403);

        return;
      }

      sockets.client.close(POLICY_VIOLATION, reason);
      sockets.service?.close(POLICY_VIOLATION, reason);
    }
  };

  const release = () => removeTunnelConnection(connection);

  socket.once('close', () => {
    release();

    if (!sockets.client) giveUp(400);
  });

  if (!addTunnelConnection(connection)) {
    giveUp(429);

    return;
  }

  let target: string;

  try {
    const user = await getUserByToken(token);

    if (user?.id !== userId || !isTunnelLoginActive(token)) {
      release();
      giveUp(401);

      return;
    }

    ({ target } = await openPluginTunnel(pluginId, tunnelId, userId));
  } catch (error) {
    release();
    giveUp(getStatus(error));

    return;
  }

  if (ended) return;

  const fail = (reason: string) => {
    release();

    if (ended) return;

    logger.debug(
      'Tunnel %s of %s could not reach its service: %s',
      tunnelId,
      pluginId,
      reason
    );

    giveUp(502);
  };

  // appended as text on purpose, see isPluginTunnelPath
  const upstream = new WebSocket(`ws://${target}${path}`, protocols, {
    ...socketOptions,
    followRedirects: false,
    handshakeTimeout: PLUGIN_TUNNEL_HANDSHAKE_TIMEOUT_MS
  });

  sockets.service = upstream;

  upstream.on('error', (error) => fail(getErrorMessage(error)));
  upstream.on('close', () => fail('closed during the handshake'));

  upstream.on('open', () => {
    if (ended) {
      upstream.terminate();

      return;
    }

    // the service can speak first, that has to wait for the program
    upstream.pause();
    chosenProtocols.set(req, upstream.protocol);

    tunnelServer.handleUpgrade(req, socket, head, (ws) => {
      sockets.client = ws;
      ended = true;

      ws.on('error', (error) =>
        logger.debug('Tunnel client error: %s', getErrorMessage(error))
      );
      ws.on('close', release);

      relayWebSockets(ws, upstream);
      keepWebSocketAlive(ws);
      keepWebSocketAlive(upstream);

      upstream.resume();
    });
  });
};

export { pluginTunnelUpgradeHandler };
