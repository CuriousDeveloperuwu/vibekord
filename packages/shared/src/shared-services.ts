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
  ports: TSharedServicePort[];
  // shared from this login, so this app has the ports
  isOwn: boolean;
  isRestricted: boolean;
  // only the person sharing learns who is connected
  connectedUserIds: number[];
};

export type TSharedServicesState = {
  canShare: boolean;
  canUse: boolean;
  services: TSharedService[];
};

/** somebody wants to connect, the app that shares the service has to join them */
export type TSharedServiceJoin = {
  serviceId: string;
  connectionId: string;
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
    .max(SHARED_SERVICES_MAX_MBIT)
});

export type TSharedServicesSettings = z.infer<typeof zSharedServicesSettings>;
