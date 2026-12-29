import {
  ActivityLogType,
  Permission,
  zSharedServicesSettings
} from '@sharkord/shared';
import {
  getSharedServicesSettings,
  setSharedServicesSettings
} from '../../helpers/shared-services-settings';
import { enqueueActivityLog } from '../../queues/activity-log';
import {
  endAllSharing,
  publishSharedServicesChange
} from '../../runtimes/shared-services';
import { protectedProcedure } from '../../utils/trpc';

const updateSettingsRoute = protectedProcedure
  // older clients do not know all of them
  .input(zSharedServicesSettings.partial())
  .mutation(async ({ ctx, input }) => {
    await ctx.needsPermission(Permission.MANAGE_SETTINGS);

    const settings = { ...getSharedServicesSettings(), ...input };

    await setSharedServicesSettings(settings);

    if (!settings.enabled) endAllSharing();

    publishSharedServicesChange();

    enqueueActivityLog({
      type: ActivityLogType.EDIT_SERVER_SETTINGS,
      userId: ctx.userId,
      details: { values: { sharedServices: settings } }
    });
  });

export { updateSettingsRoute };
