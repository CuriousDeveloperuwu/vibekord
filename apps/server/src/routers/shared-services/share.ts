import { Permission, zSharedServiceOffer } from '@sharkord/shared';
import { isLoginActive } from '../../helpers/login-access';
import { getSharedServicesSettings } from '../../helpers/shared-services-settings';
import { createSharedService } from '../../runtimes/shared-services';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const shareRoute = protectedProcedure
  .input(zSharedServiceOffer)
  .mutation(async ({ ctx, input }) => {
    await ctx.needsPermission(Permission.SHARE_SERVICES);

    const { enabled } = getSharedServicesSettings();

    invariant(enabled, {
      code: 'FORBIDDEN',
      message: 'Shared services are turned off on this server.'
    });

    // the login can end while the permission is checked
    invariant(isLoginActive(ctx.token), {
      code: 'UNAUTHORIZED',
      message: 'You must be authenticated to perform this action.'
    });

    const serviceId = createSharedService(
      { userId: ctx.userId, userName: ctx.user.name, token: ctx.token },
      input
    );

    invariant(serviceId, {
      code: 'TOO_MANY_REQUESTS',
      message: 'You are sharing too many services. Stop one first.'
    });

    return serviceId;
  });

export { shareRoute };
