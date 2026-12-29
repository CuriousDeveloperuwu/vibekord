import {
  Permission,
  ServerEvents,
  SHARED_SERVICE_CONNECT_TIMEOUT_MS,
  type TSharedService,
  type TSharedServiceConnection,
  type TSharedServiceOffer
} from '@sharkord/shared';
import { randomBytes, randomUUID } from 'crypto';
import { getUserIdsWithPermission } from '../db/queries/roles';
import { getSharedServicesSettings } from '../helpers/shared-services-settings';
import { pubsub } from '../utils/pubsub';

const MAX_SERVICES_PER_USER = 5;
const MAX_CONNECTIONS_PER_USER = 16;
const MAX_CONNECTIONS_PER_SERVICE = 64;
// a short burst passes at full speed
const BURST_MS = 250;

type TLogin = { userId: number; token: string };

type TService = TLogin &
  TSharedServiceOffer & {
    id: string;
    removedUserIds: Set<number>;
  };

type TConnectionRole = 'host' | 'guest';

type TConnection = {
  id: string;
  serviceId: string;
  host: TLogin;
  guest: TLogin;
  isConnected: boolean;
  timeout: ReturnType<typeof setTimeout>;
  // closes whatever the two apps have opened for it by now
  closers: Set<(reason: string) => void>;
};

type TTicket = { connectionId: string; role: TConnectionRole; token: string };

const services = new Map<string, TService>();
const connections = new Map<string, TConnection>();
const tickets = new Map<string, TTicket>();
// until when each user has used up their bandwidth
const busyUntil = new Map<number, number>();

const publishSharedServicesChange = () =>
  pubsub.publish(ServerEvents.SHARED_SERVICES_CHANGE, null);

const isAllowed = (service: TService, userId: number) => {
  if (service.userId === userId) return true;
  if (service.removedUserIds.has(userId)) return false;

  return service.allowedUserIds?.includes(userId) ?? true;
};

const endConnection = (connection: TConnection, reason: string) => {
  if (!connections.delete(connection.id)) return;

  clearTimeout(connection.timeout);

  for (const [ticket, { connectionId }] of tickets) {
    if (connectionId === connection.id) tickets.delete(ticket);
  }

  const remaining = [...connections.values()];

  for (const { userId } of [connection.host, connection.guest]) {
    const isBusy = remaining.some(
      ({ host, guest }) => host.userId === userId || guest.userId === userId
    );

    if (!isBusy) busyUntil.delete(userId);
  }

  for (const close of connection.closers) close(reason);

  if (connection.isConnected) publishSharedServicesChange();
};

const endConnectionsWhere = (
  matches: (connection: TConnection) => boolean,
  reason: string
) => {
  for (const connection of [...connections.values()]) {
    if (matches(connection)) endConnection(connection, reason);
  }
};

const endServicesWhere = (
  matches: (service: TService) => boolean,
  reason: string
) => {
  const ended = [...services.values()].filter(matches);

  if (ended.length === 0) return;

  for (const { id } of ended) services.delete(id);

  endConnectionsWhere(({ serviceId }) => !services.has(serviceId), reason);
  publishSharedServicesChange();
};

/** undefined when the user shares too many services already */
const createSharedService = (login: TLogin, offer: TSharedServiceOffer) => {
  const own = [...services.values()].filter(
    ({ userId }) => userId === login.userId
  );

  if (own.length >= MAX_SERVICES_PER_USER) return undefined;

  const id = randomUUID();

  services.set(id, { ...login, ...offer, id, removedUserIds: new Set() });
  publishSharedServicesChange();

  return id;
};

/** only services the user may connect to, so nobody learns about the others */
const findSharedService = (id: string, userId: number) => {
  const service = services.get(id);

  return service && isAllowed(service, userId) ? service : undefined;
};

const endSharedService = (id: string) =>
  endServicesWhere((service) => service.id === id, 'The service was stopped');

const removeSharedServiceUser = (service: TService, userId: number) => {
  service.removedUserIds.add(userId);

  endConnectionsWhere(
    ({ serviceId, guest }) =>
      serviceId === service.id && guest.userId === userId,
    'Access ended'
  );
  publishSharedServicesChange();
};

const getSharedServices = (login: TLogin, canUse: boolean): TSharedService[] =>
  [...services.values()]
    .filter(
      (service) =>
        service.userId === login.userId ||
        (canUse && isAllowed(service, login.userId))
    )
    .map((service) => {
      const isOwn = service.token === login.token;
      const connected = [...connections.values()].filter(
        ({ serviceId, isConnected }) => serviceId === service.id && isConnected
      );

      return {
        id: service.id,
        userId: service.userId,
        name: service.name,
        ports: service.ports,
        isOwn,
        isRestricted: service.allowedUserIds !== null,
        connectedUserIds: isOwn
          ? [...new Set(connected.map(({ guest }) => guest.userId))]
          : []
      };
    });

const createTicket = (details: TTicket) => {
  const ticket = randomBytes(32).toString('hex');

  tickets.set(ticket, details);

  return ticket;
};

/** undefined when the user or the service has too many connections already */
const createSharedServiceConnection = (
  service: TService,
  guest: TLogin
): TSharedServiceConnection | undefined => {
  let ofUser = 0;
  let ofService = 0;

  for (const other of connections.values()) {
    if (other.guest.userId === guest.userId) ofUser++;
    if (other.serviceId === service.id) ofService++;
  }

  if (ofUser >= MAX_CONNECTIONS_PER_USER) return undefined;
  if (ofService >= MAX_CONNECTIONS_PER_SERVICE) return undefined;

  const id = randomUUID();
  const connection: TConnection = {
    id,
    serviceId: service.id,
    host: { userId: service.userId, token: service.token },
    guest,
    isConnected: false,
    timeout: setTimeout(
      () => endConnection(connection, 'The other side did not connect'),
      SHARED_SERVICE_CONNECT_TIMEOUT_MS
    ),
    closers: new Set()
  };

  connections.set(id, connection);

  const ticket = createTicket({
    connectionId: id,
    role: 'guest',
    token: guest.token
  });

  pubsub.publishFor(service.userId, ServerEvents.SHARED_SERVICE_JOIN, {
    serviceId: service.id,
    connectionId: id
  });

  return { connectionId: id, ticket };
};

/** the ticket for the side that shares. undefined unless this login has to join */
const joinSharedServiceConnection = (connectionId: string, token: string) => {
  const connection = connections.get(connectionId);

  if (!connection || connection.isConnected) return undefined;
  if (connection.host.token !== token) return undefined;

  return createTicket({ connectionId, role: 'host', token });
};

// it is spent by the first attempt, also when that one is refused
const consumeSharedServiceTicket = (ticket: string, token: string) => {
  const details = tickets.get(ticket);

  tickets.delete(ticket);

  if (!details || details.token !== token) return undefined;

  const connection = connections.get(details.connectionId);

  return connection && { connection, role: details.role };
};

const markSharedServiceConnected = (connection: TConnection) => {
  connection.isConnected = true;
  clearTimeout(connection.timeout);
  publishSharedServicesChange();
};

/** counts for both users and returns how long the connection has to wait */
const throttleSharedService = (
  { host, guest }: TConnection,
  bytes: number,
  now = Date.now()
) => {
  const { maxMbitPerUser } = getSharedServicesSettings();
  const durationMs = (bytes * 8) / (maxMbitPerUser * 1_000);
  let delayMs = 0;

  for (const userId of new Set([host.userId, guest.userId])) {
    const from = Math.max(busyUntil.get(userId) ?? 0, now - BURST_MS);
    const until = from + durationMs;

    busyUntil.set(userId, until);
    delayMs = Math.max(delayMs, until - now);
  }

  return delayMs;
};

const endSharingWhere = (
  matches: (login: TLogin) => boolean,
  reason: string
) => {
  endServicesWhere(matches, reason);
  endConnectionsWhere(({ guest }) => matches(guest), reason);
};

const endUserSharing = (userId: number) =>
  endSharingWhere((login) => login.userId === userId, 'Signed out');

const endLoginSharing = (token: string) =>
  endSharingWhere((login) => login.token === token, 'Signed out');

const endAllSharing = () =>
  endServicesWhere(() => true, 'Shared services were turned off');

/** for changes of roles */
const endRevokedSharing = async () => {
  const hostIds = [...services.values()].map(({ userId }) => userId);
  const guestIds = [...connections.values()].map(({ guest }) => guest.userId);
  const [allowedHostIds, allowedGuestIds] = await Promise.all([
    getUserIdsWithPermission(hostIds, Permission.SHARE_SERVICES),
    getUserIdsWithPermission(guestIds, Permission.USE_SHARED_SERVICES)
  ]);

  // whoever came later was checked by their own request
  endServicesWhere(
    ({ userId }) =>
      hostIds.includes(userId) && !allowedHostIds.includes(userId),
    'Access ended'
  );
  endConnectionsWhere(
    ({ guest }) =>
      guestIds.includes(guest.userId) &&
      !allowedGuestIds.includes(guest.userId),
    'Access ended'
  );
  publishSharedServicesChange();
};

const getSharedServiceConnectionCount = () => connections.size;

export {
  consumeSharedServiceTicket,
  createSharedService,
  createSharedServiceConnection,
  endAllSharing,
  endConnection,
  endLoginSharing,
  endRevokedSharing,
  endSharedService,
  endUserSharing,
  findSharedService,
  getSharedServiceConnectionCount,
  getSharedServices,
  joinSharedServiceConnection,
  markSharedServiceConnected,
  MAX_CONNECTIONS_PER_USER,
  MAX_SERVICES_PER_USER,
  publishSharedServicesChange,
  removeSharedServiceUser,
  throttleSharedService
};
export type { TConnection, TConnectionRole };
