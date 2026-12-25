import {
  ActivityLogType,
  Permission,
  PluginCapabilityType,
  zPluginId
} from '@sharkord/shared';
import z from 'zod';
import { assertChannelAccess } from '../../helpers/assert-channel-access';
import { getInvokerCtxFromTrpcCtx } from '../../helpers/get-invoker-ctx-from-trpc-ctx';
import { canUseCapability } from '../../helpers/plugin-capability-access';
import { pluginManager } from '../../plugins';
import { enqueueActivityLog } from '../../queues/activity-log';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const zActionTarget = z.object({
  pluginId: zPluginId,
  actionName: z.string()
});

// a busy action must not use up the allowance of every other one. anything that is not
// registered stays in the bucket of the route
const getActionRateLimitBucket = (rawInput: unknown) => {
  const { data: target } = zActionTarget.safeParse(rawInput);

  if (!target) return undefined;

  const { pluginId, actionName } = target;
  const action = pluginManager.getAction(pluginId, actionName);

  if (!action) return undefined;

  return { key: `${pluginId}:${actionName}`, limit: action.rateLimit };
};

const executeActionRoute = protectedProcedure
  .meta({ getRateLimitBucket: getActionRateLimitBucket })
  .input(
    zActionTarget.extend({
      payload: z.unknown().optional(),
      channelId: z.number().optional()
    })
  )
  .mutation(async ({ ctx, input }) => {
    await ctx.needsPermission(Permission.USE_PLUGINS);

    invariant(
      await canUseCapability(
        ctx.user.id,
        input.pluginId,
        PluginCapabilityType.ACTION,
        input.actionName
      ),
      {
        code: 'FORBIDDEN',
        message: 'This action is not available.'
      }
    );

    const action = pluginManager.getOperation(
      input.pluginId,
      PluginCapabilityType.ACTION,
      input.actionName
    );

    invariant(action, {
      code: 'BAD_REQUEST',
      message: `Action "${input.actionName}" not found for plugin "${input.pluginId}"`
    });

    if (input.channelId) {
      await assertChannelAccess(ctx, input.channelId);
    }

    try {
      const response = await pluginManager.executeAction(
        input.pluginId,
        input.actionName,
        getInvokerCtxFromTrpcCtx(ctx, {
          source: 'api',
          channelId: input.channelId
        }),
        input.payload
      );

      return response;
    } finally {
      enqueueActivityLog({
        type: ActivityLogType.EXECUTED_PLUGIN_ACTION,
        userId: ctx.user.id,
        details: {
          pluginId: input.pluginId,
          actionName: input.actionName,
          payload:
            'logPayload' in action && action.logPayload === false
              ? undefined
              : input.payload
        }
      });
    }
  });

export { executeActionRoute };
