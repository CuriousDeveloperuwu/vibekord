import { hasVibekordCapability, RateLimiter } from '@sharkord/shared';
import { z } from 'zod';
import { getCurrentVoiceRuntime } from '../../helpers/get-current-voice-runtime';
import { getConnectionNegotiation } from '../../helpers/vibekord-negotiation';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const restartProducerIceRoute = protectedProcedure
  .meta({ rateLimit: RateLimiter.VOICE_STREAM })
  .input(z.object({ transportId: z.string().min(1).max(128) }))
  .mutation(async ({ ctx, input }) => {
    const { runtime, channelId } = await getCurrentVoiceRuntime(ctx);
    invariant(
      hasVibekordCapability(
        getConnectionNegotiation(ctx.getOwnWs()),
        'voice-ice-restart-v1'
      ),
      {
        code: 'FORBIDDEN',
        message: 'ICE recovery not negotiated'
      }
    );
    const transport = runtime.getProducerTransport(ctx.user.id);
    invariant(
      transport && !transport.closed && transport.id === input.transportId,
      {
        code: 'NOT_FOUND',
        message: 'Producer transport not found'
      }
    );
    const iceParameters = await transport.restartIce();
    invariant(
      ctx.currentVoiceChannelId === channelId &&
        runtime.getProducerTransport(ctx.user.id) === transport &&
        !transport.closed,
      {
        code: 'CONFLICT',
        message: 'Producer transport replaced'
      }
    );
    return iceParameters;
  });

export { restartProducerIceRoute };
