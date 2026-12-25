import { getRetryAfterMs } from '@sharkord/shared';
import { TRPCError } from '@trpc/server';
import { beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { initTest } from '../../__tests__/helpers';
import { loadMockedPlugins, resetPluginMocks } from '../../__tests__/mocks';
import { getRateLimits, setRateLimits } from '../../helpers/rate-limits';
import { pluginManager } from '../../plugins';
import { t } from '../../utils/trpc';

const TOO_MANY = 'Too many requests. Please try again shortly.';

const formatError = (error: unknown) => {
  if (!(error instanceof TRPCError)) throw error;

  // the caller throws the raw error, a real client receives the formatted one
  return t._config.errorFormatter({
    error,
    type: 'mutation',
    path: 'plugins.executeAction',
    input: undefined,
    ctx: undefined,
    shape: {
      message: error.message,
      code: -32029,
      data: { code: 'TOO_MANY_REQUESTS', httpStatus: 429 }
    }
  });
};

describe('plugin action rate limiting', () => {
  beforeAll(loadMockedPlugins);

  beforeEach(async () => {
    await resetPluginMocks();
    await pluginManager.load('plugin-b');
  });

  const run =
    (caller: Awaited<ReturnType<typeof initTest>>['caller']) =>
    (actionName: string) =>
      caller.plugins.executeAction({ pluginId: 'plugin-b', actionName });

  test('should hold an action to its own limit without touching the others', async () => {
    const { caller } = await initTest();
    const execute = run(caller);

    await execute('rate-limited');
    await execute('rate-limited');
    await expect(execute('rate-limited')).rejects.toThrow(TOO_MANY);

    await execute('echo-invoker');
  });

  test('should tell the caller how long to wait', async () => {
    const { caller } = await initTest();
    const execute = run(caller);

    await execute('rate-limited');
    await execute('rate-limited');

    const error = await execute('rate-limited').catch((reason) => reason);
    const retryAfterMs = getRetryAfterMs(formatError(error));

    expect(retryAfterMs).toBeGreaterThan(0);
    expect(retryAfterMs).toBeLessThanOrEqual(60_000);
  });

  test('should keep the server limit on top, counted per action', async () => {
    const limits = getRateLimits();

    setRateLimits({ ...limits, global: { maxRequests: 3, windowMs: 60_000 } });

    try {
      const { caller } = await initTest();
      const execute = run(caller);

      for (let i = 0; i < 3; i++) await execute('echo-invoker');

      await expect(execute('echo-invoker')).rejects.toThrow(TOO_MANY);
      await execute('rate-limited');
    } finally {
      setRateLimits(limits);
    }
  });

  test('should not give made up action names a bucket of their own', async () => {
    const limits = getRateLimits();

    setRateLimits({ ...limits, global: { maxRequests: 3, windowMs: 60_000 } });

    try {
      const { caller } = await initTest();
      const execute = run(caller);

      for (let i = 0; i < 3; i++) {
        await expect(execute(`made-up-${i}`)).rejects.toThrow('not available');
      }

      await expect(execute('made-up-3')).rejects.toThrow(TOO_MANY);
    } finally {
      setRateLimits(limits);
    }
  });
});
