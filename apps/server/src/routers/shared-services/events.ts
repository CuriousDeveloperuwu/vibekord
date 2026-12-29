import {
  getErrorMessage,
  Permission,
  ServerEvents,
  type TSharedServicesState
} from '@sharkord/shared';
import { observable } from '@trpc/server/observable';
import { getStunServer } from '../../helpers/direct-connections';
import { getSharedServicesSettings } from '../../helpers/shared-services-settings';
import { logger } from '../../logger';
import { getSharedServices } from '../../runtimes/shared-services';
import { protectedProcedure } from '../../utils/trpc';

// null while the feature is turned off or the user may not do anything with it
const onChangeRoute = protectedProcedure.subscription(({ ctx }) =>
  observable<TSharedServicesState | null>((observer) => {
    let pending = Promise.resolve();
    let isClosed = false;

    const readState = async (): Promise<TSharedServicesState | null> => {
      const [canShare, canUse] = await Promise.all([
        ctx.hasPermission(Permission.SHARE_SERVICES),
        ctx.hasPermission(Permission.USE_SHARED_SERVICES)
      ]);
      const { enabled, allowDirect } = getSharedServicesSettings();

      if (!enabled || (!canShare && !canUse)) return null;

      const connectionInfo = ctx.getConnectionInfo();
      const stunServer = getStunServer(connectionInfo?.ip);
      const login = { userId: ctx.userId, token: ctx.token };

      return {
        canShare,
        canUse,
        direct: allowDirect ? { stunServer } : undefined,
        services: getSharedServices(login, canUse)
      };
    };

    // one after the other, so an older state never arrives last
    const update = () => {
      pending = pending.then(async () => {
        if (isClosed) return;

        try {
          const state = await readState();

          if (!isClosed) observer.next(state);
        } catch (error) {
          logger.error(
            'Failed to read the shared services: %s',
            getErrorMessage(error)
          );
        }
      });
    };

    const subscription = ctx.pubsub
      .subscribe(ServerEvents.SHARED_SERVICES_CHANGE)
      .subscribe({ next: update });

    update();

    return () => {
      isClosed = true;
      subscription.unsubscribe();
    };
  })
);

const onJoinRoute = protectedProcedure.subscription(async ({ ctx }) => {
  return ctx.pubsub.subscribeFor(ctx.user.id, ServerEvents.SHARED_SERVICE_JOIN);
});

export { onChangeRoute, onJoinRoute };
