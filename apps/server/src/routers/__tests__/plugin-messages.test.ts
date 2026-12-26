import { DEFAULT_RATE_LIMITERS } from '@sharkord/shared';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test
} from 'bun:test';
import { initTest } from '../../__tests__/helpers';
import { loadMockedPlugins, resetPluginMocks } from '../../__tests__/mocks';
import {
  getRateLimits,
  loadRateLimits,
  setRateLimits
} from '../../helpers/rate-limits';
import { pluginManager } from '../../plugins';

const pluginId = 'plugin-realtime';
const TOO_MANY = 'Too many requests. Please try again shortly.';

const budget = {
  actions: { maxRequests: 200, windowMs: 10_000 },
  messages: { maxRequests: 300, windowMs: 10_000 }
};

describe('plugin messages and budgets', () => {
  beforeAll(loadMockedPlugins);

  beforeEach(async () => {
    await resetPluginMocks();
    await pluginManager.togglePlugin(pluginId, true);
  });

  afterEach(() => setRateLimits(DEFAULT_RATE_LIMITERS));

  const repeat = async (times: number, run: () => Promise<unknown>) => {
    for (let i = 0; i < times; i++) await run();
  };

  test('should deliver with the verified user and report what is left', async () => {
    const { caller } = await initTest(1);
    const left = await caller.plugins.sendMessage({ pluginId, data: { x: 1 } });

    expect(left).toMatchObject({ maxRequests: 100, remaining: 99 });
    expect(left.resetInMs).toBeGreaterThan(0);

    // a failing handler is the problem of the plugin, not of the sender
    await caller.plugins.sendMessage({ pluginId, data: 'fail' });

    expect(
      await caller.plugins.executeAction({ pluginId, actionName: 'received' })
    ).toEqual([{ userId: 1, data: { x: 1 } }]);

    const logs = pluginManager.getLogs(pluginId);

    expect(logs.some(({ message }) => message.includes('broken handler'))).toBe(
      true
    );
  });

  test('should refuse large messages and plugins without a handler', async () => {
    const { caller } = await initTest(1);

    await expect(
      caller.plugins.sendMessage({ pluginId, data: 'x'.repeat(4_096) })
    ).rejects.toThrow('4096 bytes');
    await expect(
      caller.plugins.sendMessage({ pluginId: 'plugin-a', data: 1 })
    ).rejects.toThrow('does not receive messages');
  });

  test('should slow down only this plugin and this user', async () => {
    const { caller } = await initTest(1);
    const { caller: other } = await initTest(2);
    const send = () => caller.plugins.sendMessage({ pluginId, data: 1 });

    await repeat(100, send);
    await expect(send()).rejects.toThrow(TOO_MANY);

    // refused for what this user may do, so not by the used up budget
    await expect(
      other.plugins.sendMessage({ pluginId, data: 1 })
    ).rejects.toThrow('Insufficient permissions');
    await caller.plugins.executeAction({ pluginId, actionName: 'received' });

    const { messages, actions } = await caller.plugins.getBudget({ pluginId });

    expect(messages.remaining).toBe(0);
    expect(actions.received).toMatchObject({
      maxRequests: 120,
      remaining: 119
    });
    expect(actions.other).toMatchObject({ maxRequests: 5, remaining: 5 });
  });

  test('should use the requested budget once the owner allowed it', async () => {
    const { caller } = await initTest(1);

    await caller.plugins.setBudget({ pluginId, budget });
    await repeat(150, () => caller.plugins.sendMessage({ pluginId, data: 1 }));
    await repeat(130, () =>
      caller.plugins.executeAction({ pluginId, actionName: 'received' })
    );

    const { messages, actions } = await caller.plugins.getBudget({ pluginId });

    expect(messages).toMatchObject({ maxRequests: 300, remaining: 150 });
    expect(actions.received).toMatchObject({ maxRequests: 200, remaining: 70 });

    // the action is still held to the limit it set for itself
    const other = () =>
      caller.plugins.executeAction({ pluginId, actionName: 'other' });

    await repeat(5, other);
    await expect(other()).rejects.toThrow(TOO_MANY);

    // it survives a restart, a change of the server limits, and ends with the plugin
    await caller.others.updateRateLimits(DEFAULT_RATE_LIMITERS);
    setRateLimits(DEFAULT_RATE_LIMITERS);
    await loadRateLimits();
    expect(getRateLimits().plugins).toEqual({ [pluginId]: budget });

    await caller.plugins.setBudget({ pluginId, budget: null });
    expect(getRateLimits().plugins).toEqual({});
  });

  test('should only let the owner approve what the plugin asks for', async () => {
    const { caller: owner } = await initTest(1);
    const { caller: user } = await initTest(2);

    await expect(user.plugins.setBudget({ pluginId, budget })).rejects.toThrow(
      'Only the server owner'
    );
    await expect(
      owner.plugins.setBudget({
        pluginId,
        budget: { messages: { maxRequests: 900, windowMs: 10_000 } }
      })
    ).rejects.toThrow('different limits');
  });
});
