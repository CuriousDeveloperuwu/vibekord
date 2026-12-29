const RAIL_WIDTH = 72;

const APP_ID = 'com.vibekord.Vibekord';

enum IpcChannel {
  GET_STATE = 'servers:get-state',
  STATE_CHANGED = 'servers:state-changed',
  ADD_SERVER = 'servers:add',
  REMOVE_SERVER = 'servers:remove',
  REVOKE_LINK_SCHEME = 'servers:revoke-link-scheme',
  REVOKE_TUNNELS = 'servers:revoke-tunnels',
  CLOSE_TUNNEL = 'servers:close-tunnel',
  REVOKE_SHARED_SERVICES = 'servers:revoke-shared-services',
  END_SHARED_SERVICE = 'servers:end-shared-service',
  SET_OVERLAY = 'servers:set-overlay',
  SELECT_SERVER = 'servers:select',
  RETRY_SERVER = 'servers:retry',
  SET_ADDING = 'servers:set-adding',
  SET_RAIL_HIDDEN = 'servers:set-rail-hidden',
  SET_SETTINGS_OPEN = 'settings:set-open',
  UPDATE_CLIENT_PREFERENCES = 'settings:update-client-preferences',
  SET_SERVER_SETTINGS_PANE = 'settings:set-server-pane',
  CONFIRM_LEAVE_SERVER_SETTINGS = 'settings:confirm-leave-server',
  UPDATE_SETTINGS = 'settings:update',
  CANCEL_NATIVE_ENCODER_BENCHMARK = 'settings:cancel-native-encoder-benchmark',
  GET_NATIVE_ENCODER_REPORT = 'settings:native-encoder-report',
  TOGGLE_PERFORMANCE_OVERLAY = 'advanced:toggle-performance-overlay',
  TOGGLE_MENU_BAR = 'window:toggle-menu-bar',
  GET_UPDATE_STATE = 'updates:get-state',
  UPDATE_STATE_CHANGED = 'updates:state-changed',
  CHECK_FOR_UPDATES = 'updates:check',
  DOWNLOAD_UPDATE = 'updates:download',
  INSTALL_UPDATE = 'updates:install',
  GET_APP_FOLDER = 'app-folder:get',
  OPEN_APP_FOLDER = 'app-folder:open',
  GET_LOGS_FOLDER = 'logs-folder:get',
  OPEN_LOGS_FOLDER = 'logs-folder:open',
  EXPORT_DIAGNOSTICS = 'diagnostics:export',
  SOURCE_PICK_REQUESTED = 'screen-share:pick-requested',
  ANSWER_SOURCE_PICK = 'screen-share:answer-pick'
}

export { APP_ID, IpcChannel, RAIL_WIDTH };
