import { Permission, PluginCapabilityType } from '@sharkord/shared';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test
} from 'bun:test';
import fs from 'fs/promises';
import path from 'path';
import { pluginManager } from '..';
import { getCaller, getMockedToken, initTest } from '../../__tests__/helpers';
import { resetPluginMocks } from '../../__tests__/mocks';
import { testsBaseUrl } from '../../__tests__/setup';
import { PLUGINS_PATH } from '../../helpers/paths';
import { canUseCapability } from '../../helpers/plugin-capability-access';

const SERVER_CODE = `
export const onLoad = (ctx) => {
  ctx.ui.enable({ full_screen: 'MANAGE_SETTINGS' });
  ctx.actions.register({
    name: 'guarded',
    requires: 'MANAGE_SETTINGS',
    async executes() { return 'ran'; }
  });
  ctx.commands.register({
    name: 'legacy-guarded',
    requires: 'MANAGE_SETTINGS',
    async executes() { return 'ran'; }
  });
  ctx.http.get('/guarded', (req, res) => res.end('ran'), { requires: 'MANAGE_SETTINGS' });
};
export const onUnload = () => {};
`;

const writePlugin = async (id: string, sdkVersion: number) => {
  const pluginPath = path.join(PLUGINS_PATH, id);

  await fs.mkdir(path.join(pluginPath, 'server'), { recursive: true });
  await fs.mkdir(path.join(pluginPath, 'client'), { recursive: true });
  await fs.writeFile(
    path.join(pluginPath, 'manifest.json'),
    JSON.stringify({
      id,
      name: id,
      author: 'test',
      description: 'test',
      version: '1.0.0',
      sdkVersion
    })
  );
  await fs.writeFile(path.join(pluginPath, 'server', 'index.js'), SERVER_CODE);
  await fs.writeFile(path.join(pluginPath, 'client', 'index.js'), '');
};

const v2 = 'plugin-sdk-two';
const v3 = 'plugin-sdk-three';

// user 2 cannot use plugins at all in the seed, so the check is made one level below
const canRun = (userId: number, type: PluginCapabilityType, name: string) =>
  canUseCapability(userId, v2, type, name);

describe('plugins built for an older sdk', () => {
  beforeAll(async () => {
    await writePlugin(v2, 2);
    await writePlugin(v3, 3);
  });

  beforeEach(async () => {
    await resetPluginMocks();
    await pluginManager.togglePlugin(v2, true);
  });

  afterAll(async () => {
    await pluginManager.unloadPlugins();

    for (const id of [v2, v3]) {
      await fs.rm(path.join(PLUGINS_PATH, id), { recursive: true });
    }
  });

  test('should load an SDK v2 plugin', async () => {
    const { loadError, enabled } = await pluginManager.getPluginInfo(v2);

    expect(loadError).toBeUndefined();
    expect(enabled).toBe(true);

    const { caller } = await initTest(1);

    expect(
      await caller.plugins.executeAction({
        pluginId: v2,
        actionName: 'guarded'
      })
    ).toBe('ran');
  });

  test('should still guard what declares requires', async () => {
    const { ACTION, COMMAND, COMPONENT } = PluginCapabilityType;

    expect(await canRun(1, ACTION, 'guarded')).toBe(true);
    expect(await canRun(2, ACTION, 'guarded')).toBe(false);
    expect(await canRun(2, COMMAND, 'legacy-guarded')).toBe(false);
    expect(await canRun(1, COMPONENT, 'pages')).toBe(true);
    expect(await canRun(2, COMPONENT, 'pages')).toBe(false);
    expect(
      pluginManager.getAction(v2, 'guarded')?.requiresNativePermission
    ).toBe(Permission.MANAGE_SETTINGS);
  });

  test('should still guard http routes', async () => {
    const fetchAs = async (token?: string) => {
      const response = await fetch(`${testsBaseUrl}/plugins/${v2}/guarded`, {
        headers: token ? { 'x-token': token } : {}
      });

      return response.status;
    };

    await getCaller(1);

    expect(await fetchAs()).toBe(401);
    expect(await fetchAs(await getMockedToken(2))).toBe(403);
    expect(await fetchAs(await getMockedToken(1))).toBe(200);
  });

  test('should refuse requires in an SDK v3 plugin rather than ignore it', async () => {
    await pluginManager.togglePlugin(v3, true);

    const { loadError } = await pluginManager.getPluginInfo(v3);

    expect(loadError).toContain("'guarded' uses 'requires'");
    expect(pluginManager.getAction(v3, 'guarded')).toBeUndefined();
  });
});
