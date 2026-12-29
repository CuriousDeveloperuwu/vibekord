import { Permission } from '@sharkord/shared';
import { STUN_PORT } from '../../helpers/direct-connections';
import {
  getSharedServicesSettings,
  getSteamGridDbKey
} from '../../helpers/shared-services-settings';
import { protectedProcedure } from '../../utils/trpc';

const getSettingsRoute = protectedProcedure.query(async ({ ctx }) => {
  await ctx.needsPermission(Permission.MANAGE_SETTINGS);

  // the key stays here, the page only shows that there is one
  return {
    ...getSharedServicesSettings(),
    // where this server answers when no other stun server is entered
    stunPort: STUN_PORT,
    hasSteamGridDbKey: getSteamGridDbKey() !== ''
  };
});

export { getSettingsRoute };
