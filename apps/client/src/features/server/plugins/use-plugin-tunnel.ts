import { getDesktopApi } from '@/helpers/desktop-api';
import { useVibekordConnection } from '@/lib/vibekord-connection';
import {
  hasVibekordCapability,
  type TPluginTunnelControls
} from '@sharkord/shared';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { usePluginMetadata } from './hooks';
import { usePluginId } from './plugin-id-context';
import {
  closeTunnel,
  getTunnelKey,
  getTunnels,
  isTunnel,
  openTunnel,
  subscribeToTunnels
} from './tunnels';

const usePluginTunnel = (tunnelId: string): TPluginTunnelControls => {
  const { t } = useTranslation('common');
  const pluginId = usePluginId() ?? '';
  const metadata = usePluginMetadata(pluginId);
  const negotiation = useVibekordConnection();
  const { open: tunnels, attempts } = useSyncExternalStore(
    subscribeToTunnels,
    getTunnels
  );

  const pluginName = metadata?.name ?? pluginId;
  const tunnel = tunnels.find((candidate) =>
    isTunnel(candidate, pluginId, tunnelId)
  );
  const attempt = attempts[getTunnelKey(pluginId, tunnelId)];
  const desktopApi = getDesktopApi();
  const supported =
    !!desktopApi?.openTunnel &&
    hasVibekordCapability(negotiation, 'plugin-tunnels-v1');

  const open = useCallback(
    () => openTunnel(pluginId, pluginName, tunnelId),
    [pluginId, pluginName, tunnelId]
  );
  const close = useCallback(
    () => closeTunnel(pluginId, tunnelId),
    [pluginId, tunnelId]
  );

  return useMemo(() => {
    const controls = { supported, open, close };

    if (!tunnel) {
      return {
        ...controls,
        connections: 0,
        ...(attempt ?? { status: 'closed' })
      };
    }

    return {
      ...controls,
      status: tunnel.failed ? 'error' : 'connected',
      address: `localhost:${tunnel.port}`,
      usualPort: tunnel.usualPort,
      connections: tunnel.connections,
      error: tunnel.failed ? t('tunnelUnreachable') : undefined
    };
  }, [supported, open, close, tunnel, attempt, t]);
};

export { usePluginTunnel };
