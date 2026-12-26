import {
  Permission,
  PLUGIN_MESSAGE_MAX_BYTES,
  zPluginId
} from '@sharkord/shared';
import z from 'zod';
import { canInvoke } from '../../helpers/plugin-capability-access';
import { pluginManager } from '../../plugins';
import { getMessageBucket, getMessageBudget } from '../../plugins/budgets';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const zMessageTarget = z.object({ pluginId: zPluginId });

const getMessageRateLimitBucket = (rawInput: unknown) => {
  const { data: target } = zMessageTarget.safeParse(rawInput);

  return target && getMessageBucket(target.pluginId);
};

// there is no activity log entry on purpose, a game can send several of these a second
const sendMessageRoute = protectedProcedure
  .meta({ getRateLimitBucket: getMessageRateLimitBucket })
  .input(
    zMessageTarget.extend({
      data: z
        .unknown()
        .refine(
          (data) =>
            Buffer.byteLength(JSON.stringify(data) ?? '') <=
            PLUGIN_MESSAGE_MAX_BYTES,
          `A message cannot exceed ${PLUGIN_MESSAGE_MAX_BYTES} bytes.`
        )
    })
  )
  .mutation(async ({ ctx, input }) => {
    const { pluginId, data } = input;

    await ctx.needsPermission(Permission.USE_PLUGINS);

    const handler = pluginManager.getClientMessageHandler(pluginId);

    invariant(handler, {
      code: 'NOT_FOUND',
      message: 'This plugin does not receive messages.'
    });

    invariant(await canInvoke(ctx.userId, pluginId, handler.policy), {
      code: 'FORBIDDEN',
      message: 'You cannot send messages to this plugin.'
    });

    pluginManager.deliverClientMessage(pluginId, { userId: ctx.userId, data });

    return getMessageBudget(pluginId, ctx.userId);
  });

export { sendMessageRoute };
