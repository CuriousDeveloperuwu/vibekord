import { ActivityLogType, Permission, zSteamGridDbKey } from '@sharkord/shared';
import z from 'zod';
import { isSteamGridDbKeyValid } from '../../helpers/service-icons';
import { setSteamGridDbKey } from '../../helpers/shared-services-settings';
import { enqueueActivityLog } from '../../queues/activity-log';
import { reloadSharedServiceIcons } from '../../runtimes/shared-services';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const updateSteamGridDbKeyRoute = protectedProcedure
  .input(z.object({ key: zSteamGridDbKey }))
  .mutation(async ({ ctx, input }) => {
    await ctx.needsPermission(Permission.MANAGE_SETTINGS);

    const { key } = input;

    if (key) {
      invariant(await isSteamGridDbKeyValid(key), {
        code: 'BAD_REQUEST',
        message: 'SteamGridDB did not accept this key. Check it and try again.'
      });
    }

    await setSteamGridDbKey(key);

    reloadSharedServiceIcons();

    enqueueActivityLog({
      type: ActivityLogType.EDIT_SERVER_SETTINGS,
      userId: ctx.userId,
      details: { values: { hasSteamGridDbKey: key !== '' } }
    });
  });

export { updateSteamGridDbKeyRoute };
