import {
  Permission,
  PLUGIN_PAGES_CAPABILITY,
  PluginCapabilityType,
  zPluginId
} from '@sharkord/shared';
import z from 'zod';
import { canUseCapability } from '../../helpers/plugin-capability-access';
import { pluginManager } from '../../plugins';
import { setViewedPage } from '../../plugins/page-viewers';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const PAGE_ID_MAX_LENGTH = 256;

const setActivePageRoute = protectedProcedure
  .input(
    z
      .object({
        pluginId: zPluginId,
        // pages are declared in the client bundle, so the server cannot check the id
        pageId: z.string().min(1).max(PAGE_ID_MAX_LENGTH)
      })
      .nullable()
  )
  .mutation(async ({ ctx, input }) => {
    const ws = ctx.getOwnWs();

    if (!ws) return;

    if (input) {
      await ctx.needsPermission(Permission.USE_PLUGINS);

      const canOpen =
        pluginManager.isEnabled(input.pluginId) &&
        (await canUseCapability(
          ctx.userId,
          input.pluginId,
          PluginCapabilityType.COMPONENT,
          PLUGIN_PAGES_CAPABILITY
        ));

      invariant(canOpen, {
        code: 'FORBIDDEN',
        message: 'This page is not available.'
      });
    }

    // the socket can close during the checks above, and nothing would remove it afterwards
    if (ws.readyState > ws.OPEN) return;

    setViewedPage(ws, ctx.userId, input);
  });

export { setActivePageRoute };
