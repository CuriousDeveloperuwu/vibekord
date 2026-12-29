import { Permission } from '@sharkord/shared';
import { getSharedServicesSettings } from '../../helpers/shared-services-settings';
import { protectedProcedure } from '../../utils/trpc';

const getSettingsRoute = protectedProcedure.query(async ({ ctx }) => {
  await ctx.needsPermission(Permission.MANAGE_SETTINGS);

  return getSharedServicesSettings();
});

export { getSettingsRoute };
