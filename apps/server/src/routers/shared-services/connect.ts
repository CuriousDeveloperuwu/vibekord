import { Permission } from '@sharkord/shared';
import z from 'zod';
import { isLoginActive } from '../../helpers/login-access';
import {
  createSharedServiceConnection,
  findSharedService
} from '../../runtimes/shared-services';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const connectRoute = protectedProcedure
  .input(z.object({ serviceId: z.uuid() }))
  .mutation(async ({ ctx, input }) => {
    await ctx.needsPermission(Permission.USE_SHARED_SERVICES);

    // there are none while the feature is turned off
    const service = findSharedService(input.serviceId, ctx.userId);

    invariant(service, {
      code: 'NOT_FOUND',
      message: 'This service is no longer shared.'
    });

    // the login can end while the permission is checked
    invariant(isLoginActive(ctx.token), {
      code: 'UNAUTHORIZED',
      message: 'You must be authenticated to perform this action.'
    });

    const connection = createSharedServiceConnection(service, {
      userId: ctx.userId,
      userName: ctx.user.name,
      token: ctx.token
    });

    invariant(connection, {
      code: 'TOO_MANY_REQUESTS',
      message: 'There are too many connections. Close one first.'
    });

    return connection;
  });

export { connectRoute };
