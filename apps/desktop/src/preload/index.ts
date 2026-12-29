import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { TIpcArgs, TIpcChannel, TIpcResult } from '../main/ipc/contract';
import { IpcChannel } from '../shared/constants';
import type {
  TDesktopApi,
  TServersState,
  TSourcePickRequest,
  TUpdateState
} from '../shared/types';

const invoke = <C extends TIpcChannel>(
  channel: C,
  ...args: TIpcArgs<C>
): Promise<TIpcResult<C>> => ipcRenderer.invoke(channel, ...args);

const api: TDesktopApi = {
  getState: () => invoke(IpcChannel.GET_STATE),
  onStateChange: (listener) => {
    const handler = (_event: IpcRendererEvent, state: TServersState) => {
      listener(state);
    };

    ipcRenderer.on(IpcChannel.STATE_CHANGED, handler);

    return () => {
      ipcRenderer.removeListener(IpcChannel.STATE_CHANGED, handler);
    };
  },
  addServer: (input) => invoke(IpcChannel.ADD_SERVER, input),
  removeServer: (id) => invoke(IpcChannel.REMOVE_SERVER, id),
  revokeLinkScheme: (serverId, protocol) =>
    invoke(IpcChannel.REVOKE_LINK_SCHEME, serverId, protocol),
  revokeTunnels: (serverId) => invoke(IpcChannel.REVOKE_TUNNELS, serverId),
  closeTunnel: (serverId, pluginId, tunnelId) =>
    invoke(IpcChannel.CLOSE_TUNNEL, serverId, pluginId, tunnelId),
  revokeSharedServices: (serverId) =>
    invoke(IpcChannel.REVOKE_SHARED_SERVICES, serverId),
  endSharedService: (serverId, serviceId) =>
    invoke(IpcChannel.END_SHARED_SERVICE, serverId, serviceId),
  setOverlay: (open) => invoke(IpcChannel.SET_OVERLAY, open),
  selectServer: (id) => invoke(IpcChannel.SELECT_SERVER, id),
  retryServer: (id) => invoke(IpcChannel.RETRY_SERVER, id),
  setAdding: (adding) => invoke(IpcChannel.SET_ADDING, adding),
  setRailHidden: (hidden) => invoke(IpcChannel.SET_RAIL_HIDDEN, hidden),
  setSettingsOpen: (open) => invoke(IpcChannel.SET_SETTINGS_OPEN, open),
  confirmLeaveServerSettings: () =>
    invoke(IpcChannel.CONFIRM_LEAVE_SERVER_SETTINGS),
  setServerSettingsPane: (pane) =>
    invoke(IpcChannel.SET_SERVER_SETTINGS_PANE, pane),
  updateClientPreferences: (patch) =>
    invoke(IpcChannel.UPDATE_CLIENT_PREFERENCES, patch),
  updateSettings: (settings) => invoke(IpcChannel.UPDATE_SETTINGS, settings),
  cancelNativeEncoderBenchmark: (id) =>
    invoke(IpcChannel.CANCEL_NATIVE_ENCODER_BENCHMARK, id),
  getNativeEncoderReport: (request) =>
    request
      ? invoke(IpcChannel.GET_NATIVE_ENCODER_REPORT, request)
      : invoke(IpcChannel.GET_NATIVE_ENCODER_REPORT),
  togglePerformanceOverlay: () => invoke(IpcChannel.TOGGLE_PERFORMANCE_OVERLAY),
  toggleMenuBar: () => invoke(IpcChannel.TOGGLE_MENU_BAR),
  getUpdateState: () => invoke(IpcChannel.GET_UPDATE_STATE),
  onUpdateStateChange: (listener) => {
    const handler = (_event: IpcRendererEvent, state: TUpdateState) => {
      listener(state);
    };

    ipcRenderer.on(IpcChannel.UPDATE_STATE_CHANGED, handler);

    return () => {
      ipcRenderer.removeListener(IpcChannel.UPDATE_STATE_CHANGED, handler);
    };
  },
  checkForUpdates: () => invoke(IpcChannel.CHECK_FOR_UPDATES),
  downloadUpdate: () => invoke(IpcChannel.DOWNLOAD_UPDATE),
  installUpdate: () => invoke(IpcChannel.INSTALL_UPDATE),
  getAppFolder: () => invoke(IpcChannel.GET_APP_FOLDER),
  openAppFolder: () => invoke(IpcChannel.OPEN_APP_FOLDER),
  getLogsFolder: () => invoke(IpcChannel.GET_LOGS_FOLDER),
  openLogsFolder: () => invoke(IpcChannel.OPEN_LOGS_FOLDER),
  exportDiagnostics: () => invoke(IpcChannel.EXPORT_DIAGNOSTICS),
  onSourcePickRequest: (listener) => {
    const handler = (_event: IpcRendererEvent, request: TSourcePickRequest) => {
      listener(request);
    };

    ipcRenderer.on(IpcChannel.SOURCE_PICK_REQUESTED, handler);

    return () => {
      ipcRenderer.removeListener(IpcChannel.SOURCE_PICK_REQUESTED, handler);
    };
  },
  answerSourcePick: (requestId, sourceId) =>
    invoke(IpcChannel.ANSWER_SOURCE_PICK, requestId, sourceId)
};

contextBridge.exposeInMainWorld('desktop', api);
