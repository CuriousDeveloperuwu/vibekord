import { getDesktopApi } from '@/helpers/desktop-api';
import { getTRPCClient } from '@/lib/trpc';
import { useVibekordConnection } from '@/lib/vibekord-connection';
import { hasVibekordCapability } from '@sharkord/shared';
import { useEffect } from 'react';
import { handleSubscriptionError } from '../subscription-error';
import {
  answerSharedServiceRequest,
  notifySharedService,
  setOwnSharedServices,
  setSharedServiceConnections,
  setSharedServices
} from './actions';
import { createServiceWatcher } from './helpers';

// connects the app, which has the ports, with the server, which hands out the access
const useSharedServicesBridge = () => {
  const negotiation = useVibekordConnection();

  useEffect(() => {
    const desktopApi = getDesktopApi();
    const stopConnections = desktopApi?.onSharedServiceConnections?.(
      setSharedServiceConnections
    );
    const stopOwn = desktopApi?.onOwnSharedServices?.(setOwnSharedServices);
    const stopRequests = desktopApi?.onSharedServiceRequest?.(
      answerSharedServiceRequest
    );

    return () => {
      stopConnections?.();
      stopOwn?.();
      stopRequests?.();
    };
  }, []);

  useEffect(() => {
    if (!hasVibekordCapability(negotiation, 'shared-services-v1')) return;

    const desktopApi = getDesktopApi();
    const trpc = getTRPCClient();

    const getNewServices = createServiceWatcher();

    const onChangeSub = trpc.sharedServices.onChange.subscribe(undefined, {
      onData: (state) => {
        const services = state?.services ?? [];

        setSharedServices(state);

        for (const service of getNewServices(state)) {
          notifySharedService(service);
        }

        // not from an effect, the app relies on getting this before the next answer
        desktopApi?.syncSharedServices?.(
          services.filter(({ isOwn }) => isOwn).map(({ id }) => id),
          state?.direct
        );
      },
      onError: handleSubscriptionError('onSharedServicesChange')
    });

    const onJoinSub = trpc.sharedServices.onJoin.subscribe(undefined, {
      onData: (join) => desktopApi?.joinSharedService?.(join),
      onError: handleSubscriptionError('onSharedServiceJoin')
    });

    return () => {
      onChangeSub.unsubscribe();
      onJoinSub.unsubscribe();
      setSharedServices(null);
    };
  }, [negotiation]);
};

export { useSharedServicesBridge };
