import { getDesktopApi } from '@/helpers/desktop-api';
import { getTRPCClient } from '@/lib/trpc';
import { useVibekordConnection } from '@/lib/vibekord-connection';
import { hasVibekordCapability } from '@sharkord/shared';
import { useEffect } from 'react';
import { handleSubscriptionError } from '../subscription-error';
import { closeTunnel, createTunnelTicket, setOpenTunnels } from './tunnels';

// connects the app, which has the ports, with the server, which hands out the access
const useTunnelBridge = () => {
  const negotiation = useVibekordConnection();

  useEffect(() => {
    const desktopApi = getDesktopApi();
    const stopTunnels = desktopApi?.onTunnels?.(setOpenTunnels);
    const stopTickets = desktopApi?.onTunnelTicketRequest?.(createTunnelTicket);

    return () => {
      stopTunnels?.();
      stopTickets?.();
    };
  }, []);

  useEffect(() => {
    const desktopApi = getDesktopApi();

    if (!desktopApi?.openTunnel) return;
    if (!hasVibekordCapability(negotiation, 'plugin-tunnels-v1')) return;

    const trpc = getTRPCClient();
    const subscription = trpc.plugins.onTunnelClose.subscribe(undefined, {
      onData: ({ pluginId, tunnelId }) => {
        closeTunnel(pluginId, tunnelId);
      },
      onError: handleSubscriptionError('onTunnelClose')
    });

    return () => subscription.unsubscribe();
  }, [negotiation]);
};

export { useTunnelBridge };
