import {
  hasVibekordCapability,
  Permission,
  ServerEvents,
  type TVoiceGameEvent
} from '@sharkord/shared';
import { observable } from '@trpc/server/observable';
import { z } from 'zod';
import { getCurrentVoiceRuntime } from '../../helpers/get-current-voice-runtime';
import { getConnectionNegotiation } from '../../helpers/vibekord-negotiation';
import { invariant } from '../../utils/invariant';
import type { TPubSubEvents } from '../../utils/pubsub';
import { protectedProcedure } from '../../utils/trpc';

// voice presence goes only to who can see the channel, see publishVoicePresence
const onUserJoinVoiceRoute = protectedProcedure.subscription(
  async ({ ctx }) => {
    return ctx.pubsub.subscribeFor(ctx.user.id, ServerEvents.USER_JOIN_VOICE);
  }
);

const onUserLeaveVoiceRoute = protectedProcedure.subscription(
  async ({ ctx }) => {
    return ctx.pubsub.subscribeFor(ctx.user.id, ServerEvents.USER_LEAVE_VOICE);
  }
);

const onUserUpdateVoiceStateRoute = protectedProcedure.subscription(
  async ({ ctx }) => {
    return ctx.pubsub.subscribeFor(
      ctx.user.id,
      ServerEvents.USER_VOICE_STATE_UPDATE
    );
  }
);

// reactions render on the voice cards of whichever channel the user is looking at, which is
// not necessarily the one they are connected to
const onUserVoiceReactionRoute = protectedProcedure.subscription(
  async ({ ctx }) => {
    return ctx.pubsub.subscribeFor(
      ctx.user.id,
      ServerEvents.USER_VOICE_REACTION
    );
  }
);

const onUserVoiceMovedRoute = protectedProcedure.subscription(
  async ({ ctx }) => {
    return ctx.pubsub.subscribeFor(ctx.user.id, ServerEvents.USER_VOICE_MOVED);
  }
);

const onVoiceChannelStateUpdateRoute = protectedProcedure.subscription(
  async ({ ctx }) => {
    return ctx.pubsub.subscribeFor(
      ctx.user.id,
      ServerEvents.VOICE_CHANNEL_STATE_UPDATE
    );
  }
);

const onVoiceAddExternalStreamRoute = protectedProcedure.subscription(
  async ({ ctx }) => {
    return ctx.pubsub.subscribeFor(
      ctx.user.id,
      ServerEvents.VOICE_ADD_EXTERNAL_STREAM
    );
  }
);

const onVoiceUpdateExternalStreamRoute = protectedProcedure.subscription(
  async ({ ctx }) => {
    return ctx.pubsub.subscribeFor(
      ctx.user.id,
      ServerEvents.VOICE_UPDATE_EXTERNAL_STREAM
    );
  }
);

const onVoiceRemoveExternalStreamRoute = protectedProcedure.subscription(
  async ({ ctx }) => {
    return ctx.pubsub.subscribeFor(
      ctx.user.id,
      ServerEvents.VOICE_REMOVE_EXTERNAL_STREAM
    );
  }
);

// these events are channel-scoped (only sent to users in the same voice channel)
// they relate to actual media streaming, not UI state
const onVoiceNewProducerRoute = protectedProcedure.subscription(
  async ({ ctx }) => {
    if (!ctx.currentVoiceChannelId) {
      return observable<TPubSubEvents[ServerEvents.VOICE_NEW_PRODUCER]>(
        () => () => {}
      );
    }

    return ctx.pubsub.subscribeForChannel(
      ctx.currentVoiceChannelId,
      ServerEvents.VOICE_NEW_PRODUCER
    );
  }
);

const onVoiceProducerClosedRoute = protectedProcedure.subscription(
  async ({ ctx }) => {
    if (!ctx.currentVoiceChannelId) {
      return observable<TPubSubEvents[ServerEvents.VOICE_PRODUCER_CLOSED]>(
        () => () => {}
      );
    }

    return ctx.pubsub.subscribeForChannel(
      ctx.currentVoiceChannelId,
      ServerEvents.VOICE_PRODUCER_CLOSED
    );
  }
);

const onVoiceMinigameRoute = protectedProcedure
  .input(z.object({ channelId: z.number().int().positive() }))
  .subscription(async ({ ctx, input }) => {
    const canPlay = await ctx.hasPermission(Permission.SEND_VOICE_REACTION);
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
    return observable<TVoiceGameEvent>((emit) =>
      runtime.minigames.subscribe(
        ctx.user.id,
        (event) => emit.next(event),
        canPlay
      )
    );
  });

export {
  onUserJoinVoiceRoute,
  onUserLeaveVoiceRoute,
  onUserUpdateVoiceStateRoute,
  onUserVoiceMovedRoute,
  onUserVoiceReactionRoute,
  onVoiceAddExternalStreamRoute,
  onVoiceChannelStateUpdateRoute,
  onVoiceMinigameRoute,
  onVoiceNewProducerRoute,
  onVoiceProducerClosedRoute,
  onVoiceRemoveExternalStreamRoute,
  onVoiceUpdateExternalStreamRoute
};
