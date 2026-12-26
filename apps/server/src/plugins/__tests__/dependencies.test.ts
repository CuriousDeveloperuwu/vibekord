import { zPluginManifest } from '@sharkord/shared';
import { beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'fs/promises';
import path from 'path';
import { pluginManager } from '..';
import { loadMockedPlugins, resetPluginMocks } from '../../__tests__/mocks';
import { PLUGINS_PATH } from '../../helpers/paths';
import { loadInOrder } from '../dependencies';

const provider = 'plugin-realtime';
const dependent = 'plugin-needs-realtime';

const setProviderVersion = async (version: string) => {
  const manifestPath = path.join(PLUGINS_PATH, provider, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8'));

  await fs.writeFile(manifestPath, JSON.stringify({ ...manifest, version }));
};

const getLoadError = async (pluginId: string) => {
  const { loadError } = await pluginManager.getPluginInfo(pluginId);

  return loadError;
};

describe('plugin dependencies', () => {
  beforeAll(loadMockedPlugins);

  beforeEach(async () => {
    await setProviderVersion('1.2.3');
    await resetPluginMocks();
  });

  test('should wait for the dependency, also when it is enabled later', async () => {
    await pluginManager.togglePlugin(dependent, true);
    expect(await getLoadError(dependent)).toContain('is not running');

    await pluginManager.togglePlugin(provider, true);
    expect(await getLoadError(dependent)).toBeUndefined();
    expect(
      pluginManager.getActivePluginMetadata().map((p) => p.pluginId)
    ).toEqual(expect.arrayContaining([provider, dependent]));
  });

  test('should load in order when the server starts', async () => {
    await pluginManager.togglePlugin(provider, true);
    await pluginManager.togglePlugin(dependent, true);
    await pluginManager.unloadPlugins();
    await pluginManager.loadPlugins();

    expect(await getLoadError(dependent)).toBeUndefined();
  });

  test('should stop when the dependency moves to a version that does not fit', async () => {
    await pluginManager.togglePlugin(provider, true);
    await pluginManager.togglePlugin(dependent, true);

    await pluginManager.unload(provider);
    await setProviderVersion('2.0.0');
    await pluginManager.load(provider);

    expect(await getLoadError(dependent)).toContain('v2.0.0 is installed');

    await pluginManager.unload(provider);
    await setProviderVersion('1.3.0');
    await pluginManager.load(provider);

    expect(await getLoadError(dependent)).toBeUndefined();
  });

  test('should not block on a cycle', async () => {
    const order: string[] = [];
    const loading = loadInOrder(
      new Map<string, Record<string, string>>([
        ['a', { b: '*' }],
        ['b', { c: '*' }],
        ['c', { a: '*' }],
        ['d', { c: '*' }]
      ]),
      async (pluginId) => void order.push(pluginId)
    );

    await Promise.all(loading.values());

    expect(order.toSorted()).toEqual(['a', 'b', 'c', 'd']);
    expect(order.indexOf('c')).toBeLessThan(order.indexOf('b'));
    expect(order.indexOf('c')).toBeLessThan(order.indexOf('d'));
  });

  test('should only accept version ranges and bounded budgets', () => {
    const manifest = {
      id: 'game',
      name: 'Game',
      author: 'Me',
      description: 'A game',
      sdkVersion: 3,
      version: '1.0.0'
    };
    const isValid = (extra: object) =>
      zPluginManifest.safeParse({ ...manifest, ...extra }).success;

    for (const range of [
      '^1.2.0',
      '~1.2',
      '1.x',
      '>=1.0.0 <2.0.0',
      '*',
      '^1.0.0 || ^2.0.0'
    ]) {
      expect(isValid({ dependencies: { core: range } })).toBe(true);
    }

    for (const range of ['', 'latest', 'v?', '^']) {
      expect(isValid({ dependencies: { core: range } })).toBe(false);
    }

    const messages = (maxRequests: number) => ({
      budget: { messages: { maxRequests, windowMs: 1_000 } }
    });

    expect(isValid(messages(100))).toBe(true);
    expect(isValid(messages(101))).toBe(false);
  });
});
