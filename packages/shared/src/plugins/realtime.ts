import type { TRateLimit } from '../rate-limiters';

/** what a client can send its plugin's server half in one message */
export const PLUGIN_MESSAGE_MAX_BYTES = 4 * 1024;

/** how many of those one user may send a plugin that asked for no other budget */
export const DEFAULT_PLUGIN_MESSAGE_LIMIT: TRateLimit = {
  maxRequests: 100,
  windowMs: 10_000
};

/** how many tunnel connections one user may start, a program can retry every second */
export const PLUGIN_TUNNEL_TICKET_LIMIT: TRateLimit = {
  maxRequests: 600,
  windowMs: 60_000
};

/** what is left of a limit in the current window */
export type TPluginBudgetState = {
  maxRequests: number;
  windowMs: number;
  remaining: number;
  /** time until the window starts over, 0 while nothing was used */
  resetInMs: number;
};

/** what the signed-in user has left with one plugin */
export type TPluginBudgetStatus = {
  messages: TPluginBudgetState;
  /** by action name. actions share one state when the plugin has its own budget */
  actions: Record<string, TPluginBudgetState>;
};
