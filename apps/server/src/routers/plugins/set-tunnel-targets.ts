import {
  ActivityLogType,
  OWNER_ROLE_ID,
  zPluginId,
  zPluginTunnelTargets
} from '@sharkord/shared';
import { isDeepStrictEqual } from 'util';
import z from 'zod';
import { getUserRoleIds } from '../../db/queries/roles';
import { pluginManager } from '../../plugins';
import { setApprovedTunnelTargets } from '../../plugins/tunnel-targets';
import { closeUnapprovedTunnels } from '../../plugins/tunnels';
import { enqueueActivityLog } from '../../queues/activity-log';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const setTunnelTargetsRoute = protectedProcedure
  .input(
    z.object({
      pluginId: zPluginId,
      // null takes the approval back
      targets: zPluginTunnelTargets.nullable()
    })
  )
  .mutation(async ({ ctx, input }) => {
    const { pluginId, targets } = input;
    const roleIds = await getUserRoleIds(ctx.userId);

    invariant(roleIds.includes(OWNER_ROLE_ID), {
      code: 'FORBIDDEN',
      message: 'Only the server owner can approve the services of a plugin.'
    });

    if (targets) {
      const { requestedTunnels } = await pluginManager.getPluginInfo(pluginId);

      // an update can ask for something else than what the owner was looking at
      invariant(isDeepStrictEqual(targets, requestedTunnels), {
        code: 'CONFLICT',
        message: 'The plugin asks for different services now.'
      });
    }

    await setApprovedTunnelTargets(pluginId, targets ?? undefined);

    closeUnapprovedTunnels(pluginId);

    enqueueActivityLog({
      type: ActivityLogType.EDIT_SERVER_SETTINGS,
      userId: ctx.userId,
      details: { values: { pluginTunnels: { [pluginId]: targets } } }
    });
  });

export { setTunnelTargetsRoute };
