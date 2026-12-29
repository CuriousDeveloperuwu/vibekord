import { t } from '../../utils/trpc';
import { connectRoute } from './connect';
import { onChangeRoute, onJoinRoute } from './events';
import { getSettingsRoute } from './get-settings';
import { joinRoute } from './join';
import { removeUserRoute } from './remove-user';
import { shareRoute } from './share';
import { stopRoute } from './stop';
import { updateSettingsRoute } from './update-settings';
import { updateSteamGridDbKeyRoute } from './update-steam-grid-db-key';

export const sharedServicesRouter = t.router({
  share: shareRoute,
  stop: stopRoute,
  removeUser: removeUserRoute,
  connect: connectRoute,
  join: joinRoute,
  getSettings: getSettingsRoute,
  updateSettings: updateSettingsRoute,
  updateSteamGridDbKey: updateSteamGridDbKeyRoute,
  onChange: onChangeRoute,
  onJoin: onJoinRoute
});
