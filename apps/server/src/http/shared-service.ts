import {
  getErrorMessage,
  keepWebSocketAlive,
  relayWebSockets,
  SHARED_SERVICE_MAX_MESSAGE_BYTES,
  SHARED_SERVICE_READY_MESSAGE
} from '@sharkord/shared';
import type { IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { getUserByToken } from '../db/queries/users';
import { isLoginActive } from '../helpers/login-access';
import { logger } from '../logger';
import {
  consumeSharedServiceTicket,
  endConnection,
  markSharedServiceConnected,
  throttleSharedService,
  type TConnection,
  type TConnectionRole
} from '../runtimes/shared-services';
import { getUpgradeAccess, refuseUpgrade } from './upgrade';

const POLICY_VIOLATION = 1008;

const sharedServiceServer = new WebSocketServer({
  noServer: true,
  maxPayload: SHARED_SERVICE_MAX_MESSAGE_BYTES,
  perMessageDeflate: false
});

// the first of the two apps waits here for the other one
const waiting = new WeakMap<
  TConnection,
  { role: TConnectionRole; ws: WebSocket }
>();

const connect = (
  connection: TConnection,
  role: TConnectionRole,
  ws: WebSocket
) => {
  const other = waiting.get(connection);

  if (!other) {
    waiting.set(connection, { role, ws });

    return;
  }

  waiting.delete(connection);

  // what the two send each other is encrypted, the server only passes it on
  relayWebSockets(other.ws, ws, (bytes) =>
    throttleSharedService(connection, bytes)
  );
  markSharedServiceConnected(connection);

  other.ws.send(SHARED_SERVICE_READY_MESSAGE);
  ws.send(SHARED_SERVICE_READY_MESSAGE);
};

// neither the ticket nor the token may end up in the logs or in an error
const sharedServiceUpgradeHandler = async (
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer
) => {
  socket.on('error', () => socket.destroy());

  const { ticket, token } = getUpgradeAccess(req);
  const details = consumeSharedServiceTicket(ticket, token);

  if (!details) {
    refuseUpgrade(socket, 401);

    return;
  }

  const { connection, role } = details;
  const { userId } = connection[role];
  let isEnded = false;

  const refuse = () => {
    isEnded = true;
    refuseUpgrade(socket, 403);
  };

  // known from here on, so whatever ends the access also ends a connection that is
  // still being set up
  connection.closers.add(refuse);

  const user = await getUserByToken(token);

  if (isEnded) return;

  if (user?.id !== userId || !isLoginActive(token) || socket.destroyed) {
    endConnection(connection, 'Access ended');

    return;
  }

  connection.closers.delete(refuse);

  sharedServiceServer.handleUpgrade(req, socket, head, (ws) => {
    connection.closers.add((reason) => ws.close(POLICY_VIOLATION, reason));

    ws.on('error', (error) =>
      logger.debug('Shared service client error: %s', getErrorMessage(error))
    );
    ws.on('close', () => endConnection(connection, 'The other side is gone'));
    ws.on('message', () => {
      if (connection.isConnected) return;

      // there is nobody to pass it on to yet
      endConnection(connection, 'Sent too early');
    });

    keepWebSocketAlive(ws);
    connect(connection, role, ws);
  });
};

export { sharedServiceUpgradeHandler };
