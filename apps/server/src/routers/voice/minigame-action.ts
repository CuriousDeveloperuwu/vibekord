import {
  hasVibekordCapability,
  Permission,
  RateLimiter,
  RPS_MOVES
} from '@sharkord/shared';
import { z } from 'zod';
import { getCurrentVoiceRuntime } from '../../helpers/get-current-voice-runtime';
import { getConnectionNegotiation } from '../../helpers/vibekord-negotiation';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const move = z.enum(RPS_MOVES);
const id = z.string().uuid();

const voiceMinigameActionRoute = protectedProcedure
  .meta({ rateLimit: RateLimiter.VOICE_REACTION })
  .input(
    z.object({
      channelId: z.number().int().positive(),
      action: z.discriminatedUnion('type', [
        z.object({
          type: z.literal('challenge'),
          targetId: z.number().int().positive(),
          move
        }),
        z.object({ type: z.literal('respond'), id, move }),
        z.object({ type: z.literal('cancel'), id }),
        z.object({ type: z.literal('flip') })
      ])
    })
  )
  .mutation(async ({ ctx, input }) => {
    await ctx.needsPermission(Permission.SEND_VOICE_REACTION);
    const { runtime, channelId } = await getCurrentVoiceRuntime(ctx);
    invariant(
      hasVibekordCapability(
        getConnectionNegotiation(ctx.getOwnWs()),
        'voice-minigames-v1'
      ) &&
        channelId === input.channelId &&
        runtime.getUser(ctx.user.id),
      { code: 'FORBIDDEN', message: 'Voice minigame unavailable' }
    );
    invariant(runtime.minigames.act(ctx.user.id, input.action), {
      code: 'CONFLICT',
      message: 'Voice minigame no longer available'
    });
  });

export { voiceMinigameActionRoute };
