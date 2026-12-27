import { comparePlugins, Permission } from '@sharkord/shared';
import { pluginManager } from '../../plugins';
import { getPluginOrder, getPluginPosition } from '../../plugins/plugin-order';
import { protectedProcedure } from '../../utils/trpc';

const getPluginsRoute = protectedProcedure.query(async ({ ctx }) => {
  await ctx.needsPermission(Permission.MANAGE_PLUGINS);

  const pluginIds = await pluginManager.getPluginsFromPath();

  const plugins = await Promise.all(
    pluginIds.map((pluginId) =>
      pluginManager.getPluginInfoOrPlaceholder(pluginId)
    )
  );

  const order = getPluginOrder();

  plugins.sort((a, b) =>
    comparePlugins(
      { name: a.name, position: getPluginPosition(a.id) },
      { name: b.name, position: getPluginPosition(b.id) }
    )
  );

  return { plugins, isCustomOrder: order.length > 0 };
});

export { getPluginsRoute };
