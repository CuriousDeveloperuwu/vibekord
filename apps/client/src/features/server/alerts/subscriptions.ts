import { logDebug } from '@/helpers/browser-logger';
import { isServerAtLeast } from '@/lib/server-compatibility';
import { getTRPCClient } from '@/lib/trpc';
import type { TServerAlerts } from '@sharkord/shared';
import { handleSubscriptionError } from '../subscription-error';
import { setServerAlerts } from './actions';

const subscribeToAlerts = () => {
  // an unknown subscription would end the whole session on older servers
  if (!isServerAtLeast('0.0.35')) return () => {};

  const trpc = getTRPCClient();

  const onAlertsChangeSub = trpc.others.onServerAlertsChange.subscribe(
    undefined,
    {
      onData: (alerts: TServerAlerts) => {
        logDebug('[EVENTS] others.onServerAlertsChange', alerts);
        setServerAlerts(alerts);
      },
      onError: handleSubscriptionError('onServerAlertsChange')
    }
  );

  return () => {
    onAlertsChangeSub.unsubscribe();
  };
};

export { subscribeToAlerts };
