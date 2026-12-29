import { t } from '../../utils/trpc';
import { createTunnelTicketRoute } from './create-tunnel-ticket';
import {
  onCapabilityAccessChangeRoute,
  onCommandsChangeRoute,
  onComponentsChangeRoute,
  onEphemeralResponseRoute,
  onMetadataChangeRoute,
  onNotificationRoute,
  onPluginLogRoute,
  onPushRoute,
  onTunnelCloseRoute
} from './events';
import { executeActionRoute } from './execute-action';
import { executeCommandRoute } from './execute-command';
import { getBudgetRoute } from './get-budget';
import { getCapabilitiesRoute } from './get-capabilities';
import { getCommandsRoute } from './get-commands';
import { getPluginLogsRoute } from './get-logs';
import { getPluginsRoute } from './get-plugins';
import { getSettingsRoute } from './get-settings';
import { getUserDataRoute } from './get-user-data';
import { installRoute } from './install-plugin';
import { openTunnelRoute } from './open-tunnel';
import { removeRoute } from './remove-plugin';
import { resetCapabilityAccessRoute } from './reset-capability-access';
import { sendMessageRoute } from './send-message';
import { setActivePageRoute } from './set-active-page';
import { setBudgetRoute } from './set-budget';
import { setCapabilityAccessRoute } from './set-capability-access';
import { setPluginOrderRoute } from './set-plugin-order';
import { setTunnelTargetsRoute } from './set-tunnel-targets';
import { setUserDataRoute } from './set-user-data';
import { togglePluginRoute } from './toggle-plugin';
import { updateSettingRoute } from './update-setting';

export const pluginsRouter = t.router({
  get: getPluginsRoute,
  toggle: togglePluginRoute,
  onLog: onPluginLogRoute,
  onPush: onPushRoute,
  onNotification: onNotificationRoute,
  onEphemeralResponse: onEphemeralResponseRoute,
  getLogs: getPluginLogsRoute,
  getCommands: getCommandsRoute,
  getCapabilities: getCapabilitiesRoute,
  getUserData: getUserDataRoute,
  setUserData: setUserDataRoute,
  setCapabilityAccess: setCapabilityAccessRoute,
  resetCapabilityAccess: resetCapabilityAccessRoute,
  executeCommand: executeCommandRoute,
  executeAction: executeActionRoute,
  sendMessage: sendMessageRoute,
  getBudget: getBudgetRoute,
  setBudget: setBudgetRoute,
  openTunnel: openTunnelRoute,
  createTunnelTicket: createTunnelTicketRoute,
  setTunnelTargets: setTunnelTargetsRoute,
  onTunnelClose: onTunnelCloseRoute,
  setOrder: setPluginOrderRoute,
  setActivePage: setActivePageRoute,
  onCommandsChange: onCommandsChangeRoute,
  onComponentsChange: onComponentsChangeRoute,
  onCapabilityAccessChange: onCapabilityAccessChangeRoute,
  onMetadataChange: onMetadataChangeRoute,
  getSettings: getSettingsRoute,
  updateSetting: updateSettingRoute,
  install: installRoute,
  update: installRoute,
  remove: removeRoute
});
