import {
  ChannelPermission,
  RateLimiter,
  UserStatus,
  type Permission,
  type TLocale,
  type TPluginBudgetState,
  type TRateLimit,
  type TUser
} from '@sharkord/shared';
import { initTRPC, TRPCError } from '@trpc/server';
import chalk from 'chalk';
import type WebSocket from 'ws';
import { config } from '../config';
import { getRateLimit } from '../helpers/rate-limits';
import { logger } from '../logger';
import type { TConnectionInfo } from '../types';
import { invariant } from './invariant';
import { pubsub } from './pubsub';
import {
  createRateLimiter,
  FixedWindowRateLimiter,
  getClientRateLimitKey
} from './rate-limiters/rate-limiter';

export type Context = {
  handshakeHash: string;
  authenticated: boolean;
  pubsub: typeof pubsub;
  user: TUser;
  userId: number;
  token: string;
  currentVoiceChannelId: number | undefined;
  locale: TLocale;
  hasPermission: (
    targetPermission: Permission | Permission[]
  ) => Promise<boolean>;
  needsPermission: (
    targetPermission: Permission | Permission[]
  ) => Promise<void>;
  hasChannelPermission: (
    channelId: number,
    targetPermission: ChannelPermission
  ) => Promise<boolean>;
  needsChannelPermission: (
    channelId: number,
    targetPermission: ChannelPermission
  ) => Promise<void>;
  getOwnWs: () => WebSocket | undefined;
  getStatusById: (userId: number) => UserStatus;
  setWsUserId: (userId: number) => void;
  getUserWs: (userId: number) => WebSocket[];
  getConnectionInfo: () => TConnectionInfo | undefined;
  throwValidationError: (field: string, message: string) => never;
  saveUserIp: (userId: number, ip: string) => Promise<void>;
};

type TRateLimitBucket = {
  key: string;
  // checked after the server's own limit, so it can only be stricter
  limit?: TRateLimit;
  // replaces the server's own limit, on a count that several buckets can share
  budget?: { key: string; limit: TRateLimit };
};

type TMeta = {
  rateLimit?: RateLimiter;
  // splits one route into several buckets. it runs before the input is validated, so it
  // must return nothing for input it does not know, or a caller could make up fresh buckets
  getRateLimitBucket?: (rawInput: unknown) => TRateLimitBucket | undefined;
};

class RateLimitError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super('Rate limited');
  }
}

const t = initTRPC
  .context<Context>()
  .meta<TMeta>()
  .create({
    errorFormatter: ({ shape, error }) => ({
      ...shape,
      data: {
        ...shape.data,
        retryAfterMs:
          error.cause instanceof RateLimitError
            ? error.cause.retryAfterMs
            : undefined
      }
    })
  });

const timingMiddleware = t.middleware(async ({ path, next }) => {
  if (!config.server.debug) {
    return next();
  }

  const start = performance.now();
  const result = await next();
  const end = performance.now();
  const duration = end - start;

  logger.debug(
    `${chalk.dim('[tRPC]')} ${chalk.yellow(path)} took ${chalk.green(duration.toFixed(2))} ms`
  );

  return result;
});

const authMiddleware = t.middleware(async ({ ctx, next }) => {
  invariant(ctx.authenticated, {
    code: 'UNAUTHORIZED',
    message: 'You must be authenticated to perform this action.'
  });

  return next();
});

const sessionActivityMiddleware = t.middleware(async ({ ctx, next }) => {
  const ws = ctx.getOwnWs();

  if (ws?.session) {
    ws.session.lastActiveAt = Date.now();
  }

  return next();
});

const globalRateLimiter = createRateLimiter({
  getLimit: () => getRateLimit(),
  maxEntries: 100_000
});

const bucketRateLimiter = createRateLimiter({
  getLimit: () => getRateLimit(),
  maxEntries: 100_000
});

const overrideRateLimiters = Object.fromEntries(
  Object.values(RateLimiter).map((rateLimiter) => [
    rateLimiter,
    createRateLimiter({
      getLimit: () => getRateLimit(rateLimiter)
    })
  ])
) as Record<RateLimiter, FixedWindowRateLimiter>;

const rateLimitMiddleware = t.middleware(
  async ({ ctx, next, path, type, meta, getRawInput }) => {
    // a subscription is only counted when it starts, so limiting it would just risk
    // locking a reconnecting client out of its events
    if (type === 'subscription') {
      return next();
    }

    const connectionInfo = ctx.getConnectionInfo();

    if (!connectionInfo?.ip) {
      // if we have no IP, it means we have no way to identify the client
      // if we can't identify the client, we can't apply rate limiting, so we log a warning and skip it for this request
      logger.warn(
        `${chalk.dim('[Rate Limiter tRPC]')} Missing IP address in connection info, skipping rate limiting for this request. Path: ${path}`
      );

      return next();
    }

    const limiter = meta?.rateLimit
      ? overrideRateLimiters[meta.rateLimit]
      : globalRateLimiter;

    const client = getClientRateLimitKey(
      ctx.userId ? `user:${ctx.userId}` : connectionInfo.ip
    );

    const bucket = meta?.getRateLimitBucket?.(await getRawInput());
    const key = bucket
      ? `${path}:${bucket.key}:${client}`
      : `${path}:${client}`;

    const { budget } = bucket ?? {};

    let rateLimit = budget
      ? bucketRateLimiter.consume(
          `${path}:${budget.key}:${client}`,
          budget.limit
        )
      : limiter.consume(key);

    if (rateLimit.allowed && bucket?.limit) {
      rateLimit = bucketRateLimiter.consume(key, bucket.limit);
    }

    if (!rateLimit.allowed) {
      logger.debug(
        `${chalk.dim('[Rate Limiter tRPC]')} ${path} rate limited for key "${key}"`
      );

      throw new TRPCError({
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many requests. Please try again shortly.',
        cause: new RateLimitError(rateLimit.retryAfterMs)
      });
    }

    return next();
  }
);

// what a user has left in a bucket, following the same keys as the middleware above
const peekRateLimit = (
  path: string,
  bucket: TRateLimitBucket | undefined,
  userId: number
): TPluginBudgetState => {
  const client = getClientRateLimitKey(`user:${userId}`);
  const key = bucket ? `${path}:${bucket.key}:${client}` : `${path}:${client}`;
  const { budget, limit } = bucket ?? {};
  const serverLimit = budget?.limit ?? getRateLimit();

  const states = [
    {
      ...serverLimit,
      ...(budget
        ? bucketRateLimiter.peek(
            `${path}:${budget.key}:${client}`,
            budget.limit
          )
        : globalRateLimiter.peek(key))
    }
  ];

  if (limit) {
    states.push({ ...limit, ...bucketRateLimiter.peek(key, limit) });
  }

  // the one that runs out first is the one that matters
  return states.reduce((tightest, state) =>
    state.remaining < tightest.remaining ? state : tightest
  );
};

// this should be used for all queries and mutations apart from the join server one
// it prevents users that only are connected to the wss but did not join the server from accessing protected procedures
const protectedProcedure = t.procedure
  .use(timingMiddleware)
  .use(authMiddleware)
  .use(sessionActivityMiddleware)
  .use(rateLimitMiddleware);

const publicProcedure = t.procedure
  .use(timingMiddleware)
  .use(rateLimitMiddleware);

export { peekRateLimit, protectedProcedure, publicProcedure, t };
export type { TRateLimitBucket };
