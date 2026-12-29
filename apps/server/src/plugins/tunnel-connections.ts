import { Permission } from '@sharkord/shared';
import { getUserIdsWithPermission } from '../db/queries/roles';

const RECONNECT_MS = 30_000;
const TICKET_LIFETIME_MS = 30_000;
const MAX_TICKETS_PER_USER = 64;
const MAX_CONNECTIONS_PER_USER = 64;
const MAX_CONNECTIONS_PER_TUNNEL = 256;

type TTunnelTicket = {
  userId: number;
  // the login the ticket was issued to, not only the user
  token: string;
  pluginId: string;
  tunnelId: string;
};

type TTunnelConnection = TTunnelTicket & {
  close: (reason: string) => void;
};

type TLoginSession = {
  sockets: Set<object>;
  // set while the login has no connection and may still come back
  removal?: ReturnType<typeof setTimeout>;
};

const tickets = new Map<string, TTunnelTicket & { expiresAt: number }>();
const connections = new Set<TTunnelConnection>();
const sessions = new Map<string, TLoginSession>();
const socketTokens = new WeakMap<object, string>();

const closeTunnelConnections = (
  matches: (connection: TTunnelTicket) => boolean,
  reason: string
) => {
  for (const connection of [...connections]) {
    if (!matches(connection)) continue;

    connections.delete(connection);
    connection.close(reason);
  }

  for (const [ticket, details] of tickets) {
    if (matches(details)) tickets.delete(ticket);
  }
};

const endLogin = (token: string) => {
  clearTimeout(sessions.get(token)?.removal);
  sessions.delete(token);

  closeTunnelConnections(
    (connection) => connection.token === token,
    'Signed out'
  );
};

const markTunnelLoginOnline = (socket: object | undefined, token: string) => {
  if (!socket) return;

  const session = sessions.get(token) ?? { sockets: new Set() };

  clearTimeout(session.removal);

  session.removal = undefined;
  session.sockets.add(socket);
  sessions.set(token, session);
  socketTokens.set(socket, token);
};

// a short interruption must not end a tunnel, the app connects again by itself
const markTunnelLoginOffline = (socket: object) => {
  const token = socketTokens.get(socket);
  const session = token === undefined ? undefined : sessions.get(token);

  if (token === undefined || !session) return;
  if (!session.sockets.delete(socket) || session.sockets.size > 0) return;

  session.removal = setTimeout(() => endLogin(token), RECONNECT_MS);
};

const endTunnelLogin = (socket: object) => {
  const token = socketTokens.get(socket);

  if (token !== undefined) endLogin(token);
};

const isTunnelLoginActive = (token: string) => sessions.has(token);

const closeUserTunnels = (userId: number) =>
  closeTunnelConnections(
    (connection) => connection.userId === userId,
    'Signed out'
  );

// for changes of roles, everything else is up to the plugin
const closeRevokedTunnels = async () => {
  const userIds = [...new Set([...connections].map(({ userId }) => userId))];

  if (userIds.length === 0) return;

  const allowed = new Set(
    await getUserIdsWithPermission(userIds, Permission.USE_PLUGINS)
  );

  closeTunnelConnections(
    ({ userId }) => userIds.includes(userId) && !allowed.has(userId),
    'Access ended'
  );
};

const createTunnelTicket = (details: TTunnelTicket) => {
  const now = Date.now();
  let count = 0;

  for (const [ticket, { expiresAt, userId }] of tickets) {
    if (expiresAt <= now) tickets.delete(ticket);
    else if (userId === details.userId) count++;
  }

  if (count >= MAX_TICKETS_PER_USER) return undefined;

  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const ticket = Buffer.from(bytes).toString('hex');

  tickets.set(ticket, { ...details, expiresAt: now + TICKET_LIFETIME_MS });

  return ticket;
};

// it is spent by the first attempt, also when that one is refused
const consumeTunnelTicket = (
  ticket: string,
  token: string
): TTunnelTicket | undefined => {
  const details = tickets.get(ticket);

  tickets.delete(ticket);

  if (!details || details.expiresAt <= Date.now()) return undefined;
  if (details.token !== token) return undefined;

  return details;
};

/** false when the user or the tunnel has too many connections already */
const addTunnelConnection = (connection: TTunnelConnection) => {
  const { userId, pluginId, tunnelId } = connection;
  let ofUser = 0;
  let ofTunnel = 0;

  for (const other of connections) {
    if (other.userId === userId) ofUser++;

    if (other.pluginId === pluginId && other.tunnelId === tunnelId) ofTunnel++;
  }

  if (ofUser >= MAX_CONNECTIONS_PER_USER) return false;
  if (ofTunnel >= MAX_CONNECTIONS_PER_TUNNEL) return false;

  connections.add(connection);

  return true;
};

const removeTunnelConnection = (connection: TTunnelConnection) => {
  connections.delete(connection);
};

const getTunnelConnectionCount = () => connections.size;

export {
  addTunnelConnection,
  closeRevokedTunnels,
  closeTunnelConnections,
  closeUserTunnels,
  consumeTunnelTicket,
  createTunnelTicket,
  endTunnelLogin,
  getTunnelConnectionCount,
  isTunnelLoginActive,
  markTunnelLoginOffline,
  markTunnelLoginOnline,
  MAX_CONNECTIONS_PER_USER,
  RECONNECT_MS,
  removeTunnelConnection,
  TICKET_LIFETIME_MS
};
export type { TTunnelConnection, TTunnelTicket };
