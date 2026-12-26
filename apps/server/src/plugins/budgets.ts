import {
  DEFAULT_PLUGIN_MESSAGE_LIMIT,
  type TPluginBudget,
  type TPluginBudgetState,
  type TPluginBudgetStatus,
  type TRateLimit
} from '@sharkord/shared';
import { pluginManager } from '.';
import { updateSettings } from '../db/mutations/server';
import { getRateLimits, setRateLimits } from '../helpers/rate-limits';
import { peekRateLimit, type TRateLimitBucket } from '../utils/trpc';

const ACTION_PATH = 'plugins.executeAction';
const MESSAGE_PATH = 'plugins.sendMessage';

const getApprovedBudget = (pluginId: string): TPluginBudget | undefined => {
  const { plugins } = getRateLimits();

  return plugins?.[pluginId];
};

// an approval outlives an update, but only for what the plugin still asks for
const getEffectiveLimit = (
  pluginId: string,
  kind: keyof TPluginBudget
): TRateLimit | undefined => {
  const requested = pluginManager.getRequestedBudget(pluginId);

  if (!requested?.[kind]) return undefined;

  const approved = getApprovedBudget(pluginId);

  return approved?.[kind];
};

const getActionBucket = (
  pluginId: string,
  actionName: string
): TRateLimitBucket | undefined => {
  const action = pluginManager.getAction(pluginId, actionName);

  if (!action) return undefined;

  const budget = getEffectiveLimit(pluginId, 'actions');

  return {
    key: `${pluginId}:${actionName}`,
    limit: action.rateLimit,
    budget: budget && { key: `${pluginId}:*`, limit: budget }
  };
};

const getMessageBucket = (pluginId: string): TRateLimitBucket | undefined => {
  if (!pluginManager.getClientMessageHandler(pluginId)) return undefined;

  return {
    key: pluginId,
    budget: {
      key: pluginId,
      limit:
        getEffectiveLimit(pluginId, 'messages') ?? DEFAULT_PLUGIN_MESSAGE_LIMIT
    }
  };
};

const getMessageBudget = (
  pluginId: string,
  userId: number
): TPluginBudgetState =>
  peekRateLimit(MESSAGE_PATH, getMessageBucket(pluginId), userId);

const getBudgetStatus = (
  pluginId: string,
  userId: number
): TPluginBudgetStatus => ({
  messages: getMessageBudget(pluginId, userId),
  actions: Object.fromEntries(
    pluginManager
      .getActionNames(pluginId)
      .map((name) => [
        name,
        peekRateLimit(ACTION_PATH, getActionBucket(pluginId, name), userId)
      ])
  )
});

const setApprovedBudget = async (
  pluginId: string,
  budget: TPluginBudget | undefined
) => {
  const current = getRateLimits();
  const plugins = { ...current.plugins };

  if (budget) plugins[pluginId] = budget;
  else delete plugins[pluginId];

  const rateLimiters = { ...current, plugins };

  await updateSettings({ rateLimiters });

  setRateLimits(rateLimiters);
};

export {
  getActionBucket,
  getApprovedBudget,
  getBudgetStatus,
  getMessageBucket,
  getMessageBudget,
  setApprovedBudget
};
