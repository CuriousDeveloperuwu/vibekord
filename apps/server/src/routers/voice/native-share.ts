import {
  ChannelPermission,
  hasVibekordCapability,
  Permission,
  RateLimiter
} from '@sharkord/shared';
import { TRPCError } from '@trpc/server';
import { channelUserCan } from '../../db/queries/channels';
import { getCurrentVoiceRuntime } from '../../helpers/get-current-voice-runtime';
import {
  issueNativeShare,
  NativeShareError,
  stopNativeShare
} from '../../helpers/native-share';
import { getConnectionNegotiation } from '../../helpers/vibekord-negotiation';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const createNativeShareRoute = protectedProcedure
  .meta({ rateLimit: RateLimiter.VOICE_STREAM })
  .mutation(async ({ ctx }) => {
    const { runtime, channelId } = await getCurrentVoiceRuntime(ctx);
    await ctx.needsPermission(Permission.SHARE_SCREEN);
    invariant(
      await channelUserCan(
        channelId,
        ctx.user.id,
        ChannelPermission.SHARE_SCREEN,
        { ignoreView: true }
      ),
      { code: 'FORBIDDEN', message: 'Screen sharing is not permitted' }
    );
    invariant(
      hasVibekordCapability(
        getConnectionNegotiation(ctx.getOwnWs()),
        'native-whip-v1'
      ),
      {
        code: 'PRECONDITION_FAILED',
        message: 'Native WHIP requires a negotiated Vibekord connection'
      }
    );
    try {
      return issueNativeShare(runtime, ctx.user.id);
    } catch (error) {
      if (error instanceof NativeShareError) {
        throw new TRPCError({
          code:
            error.status === 403
              ? 'FORBIDDEN'
              : error.status === 503
                ? 'TOO_MANY_REQUESTS'
                : 'CONFLICT',
          message: error.message
        });
      }
      throw error;
    }
  });

const stopNativeShareRoute = protectedProcedure
  .meta({ rateLimit: RateLimiter.VOICE_STATE })
  .mutation(async ({ ctx }) => {
    const { runtime } = await getCurrentVoiceRuntime(ctx);
    stopNativeShare(runtime, ctx.user.id);
  });

export { createNativeShareRoute, stopNativeShareRoute };
