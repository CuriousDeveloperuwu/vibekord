import {
  ChannelPermission,
  Permission,
  RateLimiter,
  ServerEvents
} from '@sharkord/shared';
import { z } from 'zod';
import { getAffectedOnlineUserIdsForChannel } from '../../db/queries/channels';
import { assertDmChannel } from '../../db/queries/dms';
import { isInvisible } from '../../helpers/invisibility';
import { protectedProcedure } from '../../utils/trpc';

const signalTypingRoute = protectedProcedure
  .meta({ rateLimit: RateLimiter.SIGNAL_TYPING })
  .input(
    z.object({
      channelId: z.number(),
      parentMessageId: z.number().optional()
    })
  )
  .mutation(async ({ input, ctx }) => {
    await assertDmChannel(input.channelId, ctx.userId);

    await Promise.all([
      ctx.needsPermission(Permission.SEND_MESSAGES),
      ctx.needsChannelPermission(
        input.channelId,
        ChannelPermission.SEND_MESSAGES
      )
    ]);

    // it would tell that they are here before they write anything
    if (isInvisible(ctx.userId)) return;

    const affectedUserIds = await getAffectedOnlineUserIdsForChannel(
      input.channelId,
      ChannelPermission.VIEW_CHANNEL
    );

    ctx.pubsub.publishFor(affectedUserIds, ServerEvents.MESSAGE_TYPING, {
      channelId: input.channelId,
      userId: ctx.userId,
      parentMessageId: input.parentMessageId
    });
  });

export { signalTypingRoute };
