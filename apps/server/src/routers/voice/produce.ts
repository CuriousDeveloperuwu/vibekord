import {
  getMediasoupKind,
  PRODUCIBLE_STREAM_KINDS,
  RateLimiter,
  ServerEvents,
  StreamKind
} from '@sharkord/shared';
import { z } from 'zod';
import { channelUserCan } from '../../db/queries/channels';
import { getCurrentVoiceRuntime } from '../../helpers/get-current-voice-runtime';
import { STREAM_KIND_PERMISSIONS } from '../../helpers/voice-stream-permissions';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const produceRoute = protectedProcedure
  .meta({ rateLimit: RateLimiter.VOICE_STREAM })
  .input(
    z.object({
      transportId: z.string(),
      kind: z.enum(PRODUCIBLE_STREAM_KINDS),
      rtpParameters: z.any(),
      qualityLayers: z
        .array(
          z.object({
            spatialLayer: z.number().int().nonnegative(),
            label: z.string().trim().min(1)
          })
        )
        .optional()
    })
  )
  .mutation(async ({ input, ctx }) => {
    const { runtime, channelId } = await getCurrentVoiceRuntime(ctx);

    const { channel, server } = STREAM_KIND_PERMISSIONS[input.kind];

    const canProduce = await channelUserCan(channelId, ctx.user.id, channel, {
      ignoreView: true
    });

    invariant(canProduce, {
      code: 'FORBIDDEN',
      message: 'Insufficient channel permissions'
    });

    if (server) {
      await ctx.needsPermission(server);
    }

    const producerTransport = runtime.getProducerTransport(ctx.user.id);

    invariant(producerTransport, {
      code: 'NOT_FOUND',
      message: 'Producer transport not found'
    });

    invariant(
      !Array.isArray(input.rtpParameters?.encodings) ||
        input.rtpParameters.encodings.length <= 1,
      { code: 'BAD_REQUEST', message: 'Simulcast is not supported' }
    );

    const isScreen =
      input.kind === StreamKind.SCREEN ||
      input.kind === StreamKind.SCREEN_AUDIO;
    invariant(!isScreen || !runtime.hasNativeShareTransport(ctx.user.id), {
      code: 'CONFLICT',
      message: 'Stop the OBS screen share first'
    });

    const producer = await producerTransport.produce({
      kind: getMediasoupKind(input.kind),
      rtpParameters: input.rtpParameters,
      appData: { kind: input.kind, userId: ctx.user.id }
    });

    // Native ingress may have reserved the screen slot while produce was in flight.
    if (isScreen && runtime.hasNativeShareTransport(ctx.user.id)) {
      producer.close();
      invariant(false, {
        code: 'CONFLICT',
        message: 'Stop the OBS screen share first'
      });
    }

    runtime.addProducer(ctx.user.id, input.kind, producer, input.qualityLayers);

    ctx.pubsub.publishForChannel(channelId, ServerEvents.VOICE_NEW_PRODUCER, {
      channelId: channelId,
      remoteId: ctx.user.id,
      kind: input.kind
    });

    return producer.id;
  });

export { produceRoute };
