import { getDesktopApi } from '@/helpers/desktop-api';
import { getSessionStorageItem, SessionStorageKey } from '@/helpers/storage';
import { i18n } from '@/i18n';
import { getTRPCClient } from '@/lib/trpc';
import { getTrpcError, type TDesktopTunnel } from '@sharkord/shared';

type TAttempt = { status: 'connecting' } | { status: 'error'; error: string };

// the app knows which ports are open, only what happens before that is kept here
type TTunnelsState = {
  open: TDesktopTunnel[];
  attempts: Record<string, TAttempt>;
};

let state: TTunnelsState = { open: [], attempts: {} };

const listeners = new Set<() => void>();

const setState = (next: TTunnelsState) => {
  state = next;

  for (const listener of listeners) listener();
};

const subscribeToTunnels = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

const getTunnels = () => state;

const getTunnelKey = (pluginId: string, tunnelId: string) =>
  JSON.stringify([pluginId, tunnelId]);

const isTunnel = (tunnel: TDesktopTunnel, pluginId: string, tunnelId: string) =>
  tunnel.pluginId === pluginId && tunnel.tunnelId === tunnelId;

const setOpenTunnels = (open: TDesktopTunnel[]) => {
  setState({ ...state, open });
};

const setAttempt = (key: string, attempt: TAttempt | undefined) => {
  const attempts = { ...state.attempts };

  if (attempt) attempts[key] = attempt;
  else delete attempts[key];

  setState({ ...state, attempts });
};

const openTunnel = async (
  pluginId: string,
  pluginName: string,
  tunnelId: string
) => {
  const key = getTunnelKey(pluginId, tunnelId);

  if (state.attempts[key]?.status === 'connecting') return;

  setAttempt(key, { status: 'connecting' });

  try {
    const trpc = getTRPCClient();
    const desktopApi = getDesktopApi();
    const { name, preferredPort } = await trpc.plugins.openTunnel.mutate({
      pluginId,
      tunnelId
    });

    const tunnel = await desktopApi?.openTunnel?.({
      pluginId,
      pluginName,
      tunnelId,
      name,
      preferredPort
    });

    if (!tunnel) {
      setAttempt(key, {
        status: 'error',
        error: i18n.t('common:tunnelNotAllowed')
      });

      return;
    }

    setAttempt(key, undefined);
  } catch (error) {
    setAttempt(key, {
      status: 'error',
      error: getTrpcError(error, i18n.t('common:tunnelUnreachable'))
    });
  }
};

const closeTunnel = async (pluginId: string, tunnelId: string) => {
  setAttempt(getTunnelKey(pluginId, tunnelId), undefined);

  const desktopApi = getDesktopApi();

  await desktopApi?.closeTunnel?.(pluginId, tunnelId);
};

const createTunnelTicket = async (pluginId: string, tunnelId: string) => {
  const trpc = getTRPCClient();
  const token = getSessionStorageItem(SessionStorageKey.TOKEN);

  if (!token) return null;

  const ticket = await trpc.plugins.createTunnelTicket.mutate({
    pluginId,
    tunnelId
  });

  return { ticket, token };
};

export {
  closeTunnel,
  createTunnelTicket,
  getTunnelKey,
  getTunnels,
  isTunnel,
  openTunnel,
  setOpenTunnels,
  subscribeToTunnels
};
