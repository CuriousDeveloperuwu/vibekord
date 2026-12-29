import z from 'zod';
import {
  endSharedService,
  findSharedService
} from '../../runtimes/shared-services';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const stopRoute = protectedProcedure
  .input(z.object({ serviceId: z.uuid() }))
  .mutation(async ({ ctx, input }) => {
    const service = findSharedService(input.serviceId, ctx.userId);

    // no permission needed, whoever lost it can still stop what they share
    invariant(service?.userId === ctx.userId, {
      code: 'NOT_FOUND',
      message: 'This service is no longer shared.'
    });

    endSharedService(service.id);
  });

export { stopRoute };
