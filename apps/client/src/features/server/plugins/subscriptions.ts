import { logDebug } from '@/helpers/browser-logger';
import { getTRPCClient } from '@/lib/trpc';
import { captureConnectionGuard } from '@/lib/vibekord-connection';
import { handleSubscriptionError } from '../subscription-error';
import {
  processPluginComponents,
  setPluginCapabilityAccess,
  setPluginCommands,
  setPluginsMetadata,
  showPluginEphemeralResponse
} from './actions';
import { dispatchPluginPush } from './push-registry';

const subscribeToPlugins = () => {
  const trpc = getTRPCClient();
  const isCurrent = captureConnectionGuard();

  const onCommandsChangeSub = trpc.plugins.onCommandsChange.subscribe(
    undefined,
    {
      onData: (data) => {
        logDebug('[EVENTS] plugins.onCommandsChange', { data });
        setPluginCommands(data);
      },
      onError: handleSubscriptionError('onCommandsChange')
    }
  );

  const onComponentsChangeSub = trpc.plugins.onComponentsChange.subscribe(
    undefined,
    {
      onData: async (data) => {
        if (!isCurrent()) return;
        const components = await processPluginComponents(data);
        if (!isCurrent() || !components) return;

        logDebug('[EVENTS] plugins.onComponentsChange', { data, components });
      },
      onError: handleSubscriptionError('onComponentsChange')
    }
  );

  const onCapabilityAccessChangeSub =
    trpc.plugins.onCapabilityAccessChange.subscribe(undefined, {
      onData: (data) => {
        logDebug('[EVENTS] plugins.onCapabilityAccessChange', { data });
        setPluginCapabilityAccess(data);
      },
      onError: handleSubscriptionError('onCapabilityAccessChange')
    });

  const onMetadataChangeSub = trpc.plugins.onMetadataChange.subscribe(
    undefined,
    {
      onData: (data) => {
        logDebug('[EVENTS] plugins.onMetadataChange', { data });
        setPluginsMetadata(data);
      },
      onError: handleSubscriptionError('onMetadataChange')
    }
  );

  const onPushSub = trpc.plugins.onPush.subscribe(undefined, {
    onData: ({ pluginId, data }) => {
      logDebug('[EVENTS] plugins.onPush', { pluginId });
      dispatchPluginPush(pluginId, data);
    },
    onError: handleSubscriptionError('onPush')
  });

  const onEphemeralResponseSub = trpc.plugins.onEphemeralResponse.subscribe(
    undefined,
    {
      onData: (data) => {
        logDebug('[EVENTS] plugins.onEphemeralResponse', {
          pluginId: data.pluginId
        });
        showPluginEphemeralResponse(data);
      },
      onError: handleSubscriptionError('onEphemeralResponse')
    }
  );

  return () => {
    onCapabilityAccessChangeSub.unsubscribe();
    onEphemeralResponseSub.unsubscribe();
    onPushSub.unsubscribe();
    onCommandsChangeSub.unsubscribe();
    onComponentsChangeSub.unsubscribe();
    onMetadataChangeSub.unsubscribe();
  };
};

export { subscribeToPlugins };
