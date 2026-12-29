import z from 'zod';

/** where the desktop apps connect to on the server, next to the tRPC socket */
export const SHARED_SERVICE_PATH = '/shared-service';

/** the server sends it to both apps once they are connected with each other */
export const SHARED_SERVICE_READY_MESSAGE = 'ready';

export const SHARED_SERVICE_MIN_PORT = 1_024;
export const SHARED_SERVICE_MAX_PORT = 65_535;
export const SHARED_SERVICE_MAX_PORTS = 16;
export const SHARED_SERVICE_MAX_NAME_LENGTH = 50;
export const SHARED_SERVICE_MAX_USERS = 1_000;
export const SHARED_SERVICE_CONNECT_TIMEOUT_MS = 20_000;

/** a udp datagram, or a piece of a tcp stream, with what the encryption adds */
export const SHARED_SERVICE_MAX_MESSAGE_BYTES = 66 * 1_024;

export const SHARED_SERVICES_MIN_MBIT = 1;
export const SHARED_SERVICES_MAX_MBIT = 1_000;

/** where an app learns under which address others can reach it. empty for none */
export const zStunServer = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .regex(/^((stun:)?[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?)?$/)
  .transform((server) =>
    server === '' || server.startsWith('stun:') ? server : `stun:${server}`
  );

export const zSharedServicePort = z.object({
  protocol: z.enum(['tcp', 'udp']),
  port: z
    .number()
    .int()
    .min(SHARED_SERVICE_MIN_PORT)
    .max(SHARED_SERVICE_MAX_PORT)
});

export type TSharedServicePort = z.infer<typeof zSharedServicePort>;

export const isSameSharedServicePort = (
  a: TSharedServicePort,
  b: TSharedServicePort
) => a.protocol === b.protocol && a.port === b.port;

export const zSharedServicePorts = z
  .array(zSharedServicePort)
  .min(1)
  .max(SHARED_SERVICE_MAX_PORTS)
  .refine(
    (ports) =>
      ports.every(
        (port, index) =>
          ports.findIndex((other) => isSameSharedServicePort(other, port)) ===
          index
      ),
    'Every port can only be listed once'
  );

export const zSharedServiceName = z
  .string()
  .trim()
  .min(1)
  .max(SHARED_SERVICE_MAX_NAME_LENGTH);

/** what the person sharing approved in the desktop app */
export const zSharedServiceOffer = z.object({
  name: zSharedServiceName,
  // the game it was recognized as, for its icon. servers ignore names they do not know
  game: zSharedServiceName.optional(),
  // the first one is the port to join, the others are additional
  ports: zSharedServicePorts,
  // null lets everyone in who may use shared services
  allowedUserIds: z
    .array(z.number().int().positive())
    .min(1)
    .max(SHARED_SERVICE_MAX_USERS)
    .nullable()
});

export type TSharedServiceOffer = z.infer<typeof zSharedServiceOffer>;

export type TSharedService = {
  id: string;
  userId: number;
  name: string;
  // both are missing on servers from before 0.0.35-rc.6
  game?: string;
  icon?: string;
  ports: TSharedServicePort[];
  // shared from this login, so this app has the ports
  isOwn: boolean;
  isRestricted: boolean;
  // only for the person sharing and for those who are connected themselves
  connectedUserIds: number[];
};

/** what the apps need to connect with each other directly */
export const zSharedServicesDirect = z.object({ stunServer: zStunServer });

export type TSharedServicesDirect = z.infer<typeof zSharedServicesDirect>;

export type TSharedServicesState = {
  canShare: boolean;
  canUse: boolean;
  // missing while the server does not allow it, and on older ones
  direct?: TSharedServicesDirect;
  services: TSharedService[];
};

/** somebody wants to connect, the app that shares the service has to join them */
export type TSharedServiceJoin = {
  serviceId: string;
  connectionId: string;
  // missing on servers from before 0.0.35-rc.6
  userId?: number;
};

export type TSharedServiceConnection = {
  connectionId: string;
  ticket: string;
};

export const zSharedServicesSettings = z.object({
  enabled: z.boolean(),
  maxMbitPerUser: z
    .number()
    .int()
    .min(SHARED_SERVICES_MIN_MBIT)
    .max(SHARED_SERVICES_MAX_MBIT),
  allowDirect: z.boolean(),
  stunServer: zStunServer
});

export type TSharedServicesSettings = z.infer<typeof zSharedServicesSettings>;

/** empty removes it. the key itself is never sent back */
export const zSteamGridDbKey = z
  .string()
  .trim()
  .regex(/^[a-z0-9]{0,128}$/i);
