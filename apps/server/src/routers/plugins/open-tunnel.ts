import { zPluginId, zPluginTunnelId } from '@sharkord/shared';
import z from 'zod';
import { openPluginTunnel } from '../../plugins/tunnels';
import { protectedProcedure } from '../../utils/trpc';

// asked before the desktop app opens a port, the connections are checked on their own
const openTunnelRoute = protectedProcedure
  .input(z.object({ pluginId: zPluginId, tunnelId: zPluginTunnelId }))
  .mutation(async ({ ctx, input }) => {
    const { info } = await openPluginTunnel(
      input.pluginId,
      input.tunnelId,
      ctx.userId
    );

    return info;
  });

export { openTunnelRoute };
