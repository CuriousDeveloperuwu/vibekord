import {
  ActivityLogType,
  OWNER_ROLE_ID,
  zPluginBudget,
  zPluginId
} from '@sharkord/shared';
import { isDeepStrictEqual } from 'util';
import z from 'zod';
import { getUserRoleIds } from '../../db/queries/roles';
import { getRateLimits } from '../../helpers/rate-limits';
import { pluginManager } from '../../plugins';
import { setApprovedBudget } from '../../plugins/budgets';
import { enqueueActivityLog } from '../../queues/activity-log';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const setBudgetRoute = protectedProcedure
  .input(
    z.object({
      pluginId: zPluginId,
      // null takes the approval back
      budget: zPluginBudget.nullable()
    })
  )
  .mutation(async ({ ctx, input }) => {
    const { pluginId, budget } = input;
    const roleIds = await getUserRoleIds(ctx.userId);

    invariant(roleIds.includes(OWNER_ROLE_ID), {
      code: 'FORBIDDEN',
      message: 'Only the server owner can approve plugin limits.'
    });

    if (budget) {
      const { requestedBudget } = await pluginManager.getPluginInfo(pluginId);

      // an update can ask for something else than what the owner was looking at
      invariant(isDeepStrictEqual(budget, requestedBudget), {
        code: 'CONFLICT',
        message: 'The plugin asks for different limits now.'
      });
    }

    await setApprovedBudget(pluginId, budget ?? undefined);

    enqueueActivityLog({
      type: ActivityLogType.EDIT_SERVER_SETTINGS,
      userId: ctx.userId,
      details: { values: { rateLimiters: getRateLimits() } }
    });
  });

export { setBudgetRoute };
