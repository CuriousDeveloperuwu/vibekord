import { ActivityLogType, Permission, zRateLimiters } from '@sharkord/shared';
import { updateSettings } from '../../db/mutations/server';
import { getRateLimits, setRateLimits } from '../../helpers/rate-limits';
import { enqueueActivityLog } from '../../queues/activity-log';
import { protectedProcedure } from '../../utils/trpc';

const updateRateLimitsRoute = protectedProcedure
  .input(zRateLimiters)
  .mutation(async ({ input, ctx }) => {
    await ctx.needsPermission(Permission.MANAGE_RATE_LIMITS);

    // approved plugin budgets are only changed by the owner, one plugin at a time
    const { plugins } = getRateLimits();
    const rateLimiters = { ...input, plugins };

    await updateSettings({ rateLimiters });

    setRateLimits(rateLimiters);

    enqueueActivityLog({
      type: ActivityLogType.EDIT_SERVER_SETTINGS,
      userId: ctx.userId,
      details: { values: { rateLimiters: input } }
    });
  });

export { updateRateLimitsRoute };
