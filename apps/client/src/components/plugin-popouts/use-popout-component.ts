import { parsePluginModulePages } from '@/features/server/plugins/actions';
import { usePluginMetadata } from '@/features/server/plugins/hooks';
import { pluginsMetadataSelector } from '@/features/server/plugins/selectors';
import { store } from '@/features/store';
import { getPluginBundleUrl } from '@/helpers/get-plugin-bundle-url';
import { importInPopout, type TPluginPopout } from '@/helpers/plugin-popouts';
import type { TPluginPage } from '@sharkord/shared';
import { useEffect, useState } from 'react';

type TLoaded = {
  component?: TPluginPage['component'];
  isFailed: boolean;
};

const usePopoutComponent = ({
  pluginId,
  pageId,
  window: target
}: Pick<TPluginPopout, 'pluginId' | 'pageId' | 'window'>) => {
  const [loaded, setLoaded] = useState<TLoaded>({ isFailed: false });
  const metadata = usePluginMetadata(pluginId);
  const version = metadata?.version;

  useEffect(() => {
    let isCurrent = true;

    // away for a moment while the connection comes back, the running page stays
    if (!version) return;

    const load = async () => {
      let component: TLoaded['component'];

      try {
        // all of them, as in the app. games can add themselves to the page of another plugin
        const plugins = pluginsMetadataSelector(store.getState());
        const results = await importInPopout(
          target,
          plugins.map((plugin) =>
            getPluginBundleUrl(plugin.pluginId, plugin.version)
          )
        );
        const index = plugins.findIndex(
          (plugin) => plugin.pluginId === pluginId
        );
        const result = results[index];

        if (result?.status !== 'fulfilled') {
          throw result?.reason ?? new Error('The plugin is not loaded');
        }

        const pages = parsePluginModulePages(
          pluginId,
          result.value as Parameters<typeof parsePluginModulePages>[1]
        );
        const page = pages.find(({ id }) => id === pageId);

        component = page?.component;
      } catch (error) {
        console.error(`Error loading plugin ${pluginId} in a window:`, error);
      }

      if (isCurrent) setLoaded({ component, isFailed: !component });
    };

    load();

    return () => {
      isCurrent = false;
    };
  }, [target, pluginId, pageId, version]);

  return loaded;
};

export { usePopoutComponent };
