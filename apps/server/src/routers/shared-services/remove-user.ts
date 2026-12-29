import z from 'zod';
import {
  findSharedService,
  removeSharedServiceUser
} from '../../runtimes/shared-services';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const removeUserRoute = protectedProcedure
  .input(z.object({ serviceId: z.uuid(), userId: z.number().int().positive() }))
  .mutation(async ({ ctx, input }) => {
    const service = findSharedService(input.serviceId, ctx.userId);

    invariant(service?.userId === ctx.userId, {
      code: 'NOT_FOUND',
      message: 'This service is no longer shared.'
    });

    removeSharedServiceUser(service, input.userId);
  });

export { removeUserRoute };
