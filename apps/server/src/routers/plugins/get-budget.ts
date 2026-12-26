import { Permission, zPluginId } from '@sharkord/shared';
import z from 'zod';
import { getBudgetStatus } from '../../plugins/budgets';
import { protectedProcedure } from '../../utils/trpc';

const getBudgetRoute = protectedProcedure
  .input(z.object({ pluginId: zPluginId }))
  .query(async ({ ctx, input }) => {
    await ctx.needsPermission(Permission.USE_PLUGINS);

    return getBudgetStatus(input.pluginId, ctx.userId);
  });

export { getBudgetRoute };
