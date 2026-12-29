import z from 'zod';
import { joinSharedServiceConnection } from '../../runtimes/shared-services';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

// the app that shares a service answers here when somebody connects
const joinRoute = protectedProcedure
  .input(z.object({ connectionId: z.uuid() }))
  .mutation(async ({ ctx, input }) => {
    const ticket = joinSharedServiceConnection(input.connectionId, ctx.token);

    invariant(ticket, {
      code: 'NOT_FOUND',
      message: 'This connection does not exist anymore.'
    });

    return ticket;
  });

export { joinRoute };
