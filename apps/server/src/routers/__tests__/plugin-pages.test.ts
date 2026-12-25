import {
  PLUGIN_PAGES_CAPABILITY,
  PluginCapabilityMode,
  PluginCapabilityType,
  ServerEvents
} from '@sharkord/shared';
import { beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { createFakeSocket, initTest } from '../../__tests__/helpers';
import { loadMockedPlugins, resetPluginMocks } from '../../__tests__/mocks';
import { pluginManager } from '../../plugins';
import { pushToPagePluginClients } from '../../plugins/actions/push-to-plugin-clients';
import { eventBus } from '../../plugins/event-bus';
import { getPageViewers } from '../../plugins/page-viewers';
import { pubsub } from '../../utils/pubsub';
import { handleSocketClose } from '../../utils/wss';

const pluginId = 'plugin-b';
const pageId = 'game';

describe('plugin pages', () => {
  const events: string[] = [];

  beforeAll(loadMockedPlugins);

  beforeEach(async () => {
    await resetPluginMocks();
    await pluginManager.load(pluginId);

    events.length = 0;

    eventBus.register(pluginId, 'page:opened', ({ pageId, userId }) => {
      events.push(`opened ${pageId} ${userId}`);
    });
    eventBus.register(pluginId, 'page:closed', ({ pageId, userId }) => {
      events.push(`closed ${pageId} ${userId}`);
    });
  });

  // handlers run in a microtask of their own
  const settle = () => Bun.sleep(5);

  const connect = async (userId: number) => {
    const socket = createFakeSocket();
    const { caller } = await initTest(userId, { socket });

    return { caller, socket, close: () => handleSocketClose(socket) };
  };

  test('should follow a user through opening, switching and closing', async () => {
    const { caller, close } = await connect(1);

    await caller.plugins.setActivePage({ pluginId, pageId });
    expect(getPageViewers(pluginId, pageId)).toEqual([1]);

    await caller.plugins.setActivePage({ pluginId, pageId: 'scores' });
    expect(getPageViewers(pluginId, pageId)).toEqual([]);
    expect(getPageViewers(pluginId, 'scores')).toEqual([1]);

    await caller.plugins.setActivePage(null);
    expect(getPageViewers(pluginId, 'scores')).toEqual([]);

    await settle();
    expect(events).toEqual([
      'opened game 1',
      'closed game 1',
      'opened scores 1',
      'closed scores 1'
    ]);

    await close();
  });

  test('should count a user once and close with the last connection', async () => {
    const first = await connect(1);
    const second = await connect(1);

    await first.caller.plugins.setActivePage({ pluginId, pageId });
    await second.caller.plugins.setActivePage({ pluginId, pageId });
    expect(getPageViewers(pluginId, pageId)).toEqual([1]);

    await first.close();
    await settle();
    expect(events).toEqual(['opened game 1']);

    await second.close();
    await settle();
    expect(events).toEqual(['opened game 1', 'closed game 1']);
    expect(getPageViewers(pluginId, pageId)).toEqual([]);
  });

  test('should refuse a user who may not open the page', async () => {
    const { caller, close } = await connect(2);

    await expect(
      caller.plugins.setActivePage({ pluginId, pageId })
    ).rejects.toThrow('Insufficient permissions');
    expect(getPageViewers(pluginId, pageId)).toEqual([]);

    await close();
  });

  test('should refuse a page of a plugin that is not enabled', async () => {
    const { caller, close } = await connect(1);

    await expect(
      caller.plugins.setActivePage({ pluginId: 'plugin-unknown', pageId })
    ).rejects.toThrow('This page is not available.');

    await close();
  });

  test('should not track a connection that closed during the checks', async () => {
    const { caller, socket } = await connect(1);

    Object.assign(socket, { readyState: 3, OPEN: 1 });
    await caller.plugins.setActivePage({ pluginId, pageId });

    expect(getPageViewers(pluginId, pageId)).toEqual([]);
  });

  test('should push to the viewers until they lose access', async () => {
    const { caller, close } = await connect(1);
    const publishFor = spyOn(pubsub, 'publishFor');
    const push = async () => {
      publishFor.mockClear();
      await pushToPagePluginClients(pluginId, pageId, { tick: 1 });

      return publishFor.mock.calls.find(
        ([, event]) => event === ServerEvents.PLUGIN_PUSH
      )?.[0];
    };

    expect(await push()).toEqual([]);

    await caller.plugins.setActivePage({ pluginId, pageId });
    expect(await push()).toEqual([1]);

    // a component with no role granted is hidden from everyone, the owner included
    await caller.plugins.setCapabilityAccess({
      pluginId,
      type: PluginCapabilityType.COMPONENT,
      name: PLUGIN_PAGES_CAPABILITY,
      mode: PluginCapabilityMode.RESTRICTED,
      roleIds: []
    });
    expect(await push()).toEqual([]);

    await close();
  });
});
