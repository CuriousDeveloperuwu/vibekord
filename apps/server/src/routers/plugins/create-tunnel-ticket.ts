import {
  PLUGIN_TUNNEL_TICKET_LIMIT,
  zPluginId,
  zPluginTunnelId
} from '@sharkord/shared';
import z from 'zod';
import { isLoginActive } from '../../helpers/login-access';
import { createTunnelTicket } from '../../plugins/tunnel-connections';
import { openPluginTunnel } from '../../plugins/tunnels';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const TICKET_BUCKET = {
  key: 'tickets',
  budget: { key: 'tickets', limit: PLUGIN_TUNNEL_TICKET_LIMIT }
};

// every connection of a local program needs a ticket of its own
const createTunnelTicketRoute = protectedProcedure
  .meta({ getRateLimitBucket: () => TICKET_BUCKET })
  .input(z.object({ pluginId: zPluginId, tunnelId: zPluginTunnelId }))
  .mutation(async ({ ctx, input }) => {
    const { pluginId, tunnelId } = input;

    await openPluginTunnel(pluginId, tunnelId, ctx.userId);

    // the login can end while the plugin decides
    invariant(isLoginActive(ctx.token), {
      code: 'UNAUTHORIZED',
      message: 'You must be authenticated to perform this action.'
    });

    const ticket = createTunnelTicket({
      userId: ctx.userId,
      token: ctx.token,
      pluginId,
      tunnelId
    });

    invariant(ticket, {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many connections are being opened. Please try again.'
    });

    return ticket;
  });

export { createTunnelTicketRoute };
