import type {
  TActionContract,
  TContractActions,
  TContractMessages,
  TPluginActions,
  TPluginBudgetState,
  TPluginContract
} from '@sharkord/shared';
// deep import: the barrel is tree shakeable now that the package declares
// itself side effect free, and this does not rely on the bundler honouring it
import { getPluginIdFromBundleUrl } from '@sharkord/shared/src/plugins/client-sdk';

type TypedCallAction<TActions extends TActionContract> = <
  K extends keyof TActions & string
>(
  name: K,
  ...args: TActions[K]['payload'] extends void
    ? []
    : [payload: TActions[K]['payload']]
) => Promise<TActions[K]['response']>;

const getOwnPluginId = (): string => {
  const pluginId = getPluginIdFromBundleUrl(import.meta.url);

  if (!pluginId) {
    throw new Error(
      'createCallAction can only be used from plugin client code served by Sharkord.'
    );
  }

  return pluginId;
};

const createCallAction = <C extends TPluginContract>(
  actions: TPluginActions
) => {
  const pluginId = getOwnPluginId();

  const callAction: TypedCallAction<TContractActions<C>> = (name, ...args) => {
    const payload = args[0];

    return actions.executePluginAction(pluginId, name, payload) as Promise<
      TContractActions<C>[typeof name]['response']
    >;
  };

  return callAction;
};

type TypedSendMessage<C extends TPluginContract> = (
  data: TContractMessages<C>
) => Promise<TPluginBudgetState>;

const createSendMessage = <C extends TPluginContract>(
  actions: TPluginActions
): TypedSendMessage<C> => {
  const pluginId = getOwnPluginId();

  return (data) => actions.sendPluginMessage(pluginId, data);
};

const createGetBudget = (actions: TPluginActions) => {
  const pluginId = getOwnPluginId();

  return () => actions.getPluginBudget(pluginId);
};

export { createCallAction, createGetBudget, createSendMessage };
export type { TActionContract, TypedCallAction, TypedSendMessage };
