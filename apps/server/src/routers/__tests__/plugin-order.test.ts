import { beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { initTest } from '../../__tests__/helpers';
import { loadMockedPlugins, resetPluginMocks } from '../../__tests__/mocks';
import { pluginManager } from '../../plugins';
import { loadPluginOrder } from '../../plugins/plugin-order';

describe('plugin order', () => {
  beforeAll(loadMockedPlugins);

  beforeEach(async () => {
    await resetPluginMocks();
    await loadPluginOrder();
  });

  const getOrder = async () => {
    const { caller } = await initTest(1);
    const { plugins, isCustomOrder } = await caller.plugins.get();

    return { ids: plugins.map(({ id }) => id), isCustomOrder };
  };

  test('should sort by name until an admin arranges the plugins', async () => {
    const { caller } = await initTest(1);
    const byName = await getOrder();

    expect(byName.isCustomOrder).toBe(false);
    expect(byName.ids.indexOf('plugin-a')).toBeLessThan(
      byName.ids.indexOf('plugin-b')
    );

    await caller.plugins.setOrder({ pluginIds: ['plugin-b', 'plugin-a'] });
    // as after a restart
    await loadPluginOrder();

    const arranged = await getOrder();

    expect(arranged.isCustomOrder).toBe(true);
    expect(arranged.ids).toEqual([
      'plugin-b',
      'plugin-a',
      ...byName.ids.filter((id) => id !== 'plugin-a' && id !== 'plugin-b')
    ]);

    await pluginManager.load('plugin-a');

    const metadata = pluginManager
      .getActivePluginMetadata()
      .find(({ pluginId }) => pluginId === 'plugin-a');

    expect(metadata?.position).toBe(1);

    await caller.plugins.setOrder({ pluginIds: [] });
    expect(await getOrder()).toEqual(byName);
  });

  test('should need the permission to manage plugins', async () => {
    const { caller } = await initTest(2);

    await expect(
      caller.plugins.setOrder({ pluginIds: ['plugin-b'] })
    ).rejects.toThrow('Insufficient permissions');
  });
});
