import type { TPluginManifest } from '@sharkord/shared';

type TDependencies = NonNullable<TPluginManifest['dependencies']>;

class PluginDependencyError extends Error {}

const assertDependencies = (
  dependencies: TDependencies = {},
  getLoadedVersion: (pluginId: string) => string | undefined
) => {
  for (const [pluginId, range] of Object.entries(dependencies)) {
    const version = getLoadedVersion(pluginId);

    if (!version) {
      throw new PluginDependencyError(
        `This plugin needs '${pluginId}' ${range}, which is not running.`
      );
    }

    if (!Bun.semver.satisfies(version, range)) {
      throw new PluginDependencyError(
        `This plugin needs '${pluginId}' ${range}, but v${version} is installed.`
      );
    }
  }
};

/**
 * Loads everything at once, except that a plugin waits for what it depends on. A cycle is
 * not waited for, so its members fail on their own check instead of blocking the start.
 */
const loadInOrder = (
  dependenciesByPlugin: ReadonlyMap<string, TDependencies>,
  load: (pluginId: string) => Promise<void>
): Map<string, Promise<void>> => {
  const loading = new Map<string, Promise<void>>();

  const visit = (pluginId: string, ancestors: string[]): Promise<void> => {
    const existing = loading.get(pluginId);

    if (existing) return existing;

    const path = [...ancestors, pluginId];
    const awaited = Object.keys(dependenciesByPlugin.get(pluginId) ?? {})
      .filter((id) => dependenciesByPlugin.has(id) && !path.includes(id))
      .map((id) => visit(id, path));
    const result = Promise.allSettled(awaited).then(() => load(pluginId));

    loading.set(pluginId, result);

    return result;
  };

  for (const pluginId of dependenciesByPlugin.keys()) visit(pluginId, []);

  return loading;
};

export { assertDependencies, loadInOrder, PluginDependencyError };
export type { TDependencies };
