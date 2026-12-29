import { t } from '../../utils/trpc';
import { connectRoute } from './connect';
import { onChangeRoute, onJoinRoute } from './events';
import { getSettingsRoute } from './get-settings';
import { joinRoute } from './join';
import { removeUserRoute } from './remove-user';
import { shareRoute } from './share';
import { stopRoute } from './stop';
import { updateSettingsRoute } from './update-settings';

export const sharedServicesRouter = t.router({
  share: shareRoute,
  stop: stopRoute,
  removeUser: removeUserRoute,
  connect: connectRoute,
  join: joinRoute,
  getSettings: getSettingsRoute,
  updateSettings: updateSettingsRoute,
  onChange: onChangeRoute,
  onJoin: onJoinRoute
});
