import { Permission, zPluginId } from '@sharkord/shared';
import z from 'zod';
import { pluginManager } from '../../plugins';
import { setPluginOrder } from '../../plugins/plugin-order';
import { protectedProcedure } from '../../utils/trpc';

const MAX_PLUGINS = 1_000;

const setPluginOrderRoute = protectedProcedure
  .input(
    z.object({
      // an empty list goes back to sorting by name
      pluginIds: z.array(zPluginId).max(MAX_PLUGINS)
    })
  )
  .mutation(async ({ ctx, input }) => {
    await ctx.needsPermission(Permission.MANAGE_PLUGINS);

    await setPluginOrder(input.pluginIds);

    pluginManager.publishMetadata();
  });

export { setPluginOrderRoute };
