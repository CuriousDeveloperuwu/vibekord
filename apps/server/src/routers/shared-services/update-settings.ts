import {
  ActivityLogType,
  Permission,
  zSharedServicesSettings
} from '@sharkord/shared';
import { setSharedServicesSettings } from '../../helpers/shared-services-settings';
import { enqueueActivityLog } from '../../queues/activity-log';
import {
  endAllSharing,
  publishSharedServicesChange
} from '../../runtimes/shared-services';
import { protectedProcedure } from '../../utils/trpc';

const updateSettingsRoute = protectedProcedure
  .input(zSharedServicesSettings)
  .mutation(async ({ ctx, input }) => {
    await ctx.needsPermission(Permission.MANAGE_SETTINGS);

    await setSharedServicesSettings(input);

    if (!input.enabled) endAllSharing();

    publishSharedServicesChange();

    enqueueActivityLog({
      type: ActivityLogType.EDIT_SERVER_SETTINGS,
      userId: ctx.userId,
      details: { values: { sharedServices: input } }
    });
  });

export { updateSettingsRoute };
