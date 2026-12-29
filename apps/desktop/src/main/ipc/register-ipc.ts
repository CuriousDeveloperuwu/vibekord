import type { WebContents } from 'electron';
import { getShellUrl } from '../startup/shell-protocol';
import { addServerCall, registerAddServer } from './add-server';
import {
  answerSourcePickCall,
  registerAnswerSourcePick
} from './answer-source-pick';
import {
  checkForUpdatesCall,
  registerCheckForUpdates
} from './check-for-updates';
import { closeTunnelCall, registerCloseTunnel } from './close-tunnel';
import { downloadUpdateCall, registerDownloadUpdate } from './download-update';
import {
  endSharedServiceCall,
  registerEndSharedService
} from './end-shared-service';
import {
  exportDiagnosticsCall,
  registerExportDiagnostics
} from './export-diagnostics';
import { getAppFolderCall, registerGetAppFolder } from './get-app-folder';
import { getLogsFolderCall, registerGetLogsFolder } from './get-logs-folder';
import {
  cancelNativeEncoderBenchmarkCall,
  getNativeEncoderReportCall,
  registerCancelNativeEncoderBenchmark,
  registerGetNativeEncoderReport
} from './get-native-encoder-report';
import { getRailVisibleCall, registerGetRailVisible } from './get-rail-visible';
import { getStateCall, registerGetState } from './get-state';
import { getUpdateStateCall, registerGetUpdateState } from './get-update-state';
import { installUpdateCall, registerInstallUpdate } from './install-update';
import { openAppFolderCall, registerOpenAppFolder } from './open-app-folder';
import { openLogsFolderCall, registerOpenLogsFolder } from './open-logs-folder';
import { openSettingsCall, registerOpenSettings } from './open-settings';
import { registerRemoveServer, removeServerCall } from './remove-server';
import { registerRetryServer, retryServerCall } from './retry-server';
import {
  registerRevokeLinkScheme,
  revokeLinkSchemeCall
} from './revoke-link-scheme';
import {
  registerRevokeSharedServices,
  revokeSharedServicesCall
} from './revoke-shared-services';
import { registerRevokeTunnels, revokeTunnelsCall } from './revoke-tunnels';
import { registerSelectServer, selectServerCall } from './select-server';
import { isTrustedShellUrl } from './sender-trust';
import { registerSetAdding, setAddingCall } from './set-adding';
import { registerSetOverlay, setOverlayCall } from './set-overlay';
import { registerSetRailHidden, setRailHiddenCall } from './set-rail-hidden';
import {
  confirmLeaveServerSettingsCall,
  registerConfirmLeaveServerSettings,
  registerSetServerSettingsPane,
  setServerSettingsPaneCall
} from './set-server-settings-pane';
import {
  registerSetSettingsOpen,
  setSettingsOpenCall
} from './set-settings-open';
import { registerToggleMenuBar, toggleMenuBarCall } from './toggle-menu-bar';
import {
  registerTogglePerformanceOverlay,
  togglePerformanceOverlayCall
} from './toggle-performance-overlay';
import { registerToggleRail, toggleRailCall } from './toggle-rail';
import type { TIpcContext } from './types';
import {
  registerUpdateClientPreferences,
  updateClientPreferencesCall
} from './update-client-preferences';
import { registerUpdateSettings, updateSettingsCall } from './update-settings';

// the one list of ipc calls, the contract types and the registration both derive from it
const IPC_ROUTES = [
  [getStateCall, registerGetState],
  [addServerCall, registerAddServer],
  [selectServerCall, registerSelectServer],
  [retryServerCall, registerRetryServer],
  [removeServerCall, registerRemoveServer],
  [revokeLinkSchemeCall, registerRevokeLinkScheme],
  [revokeTunnelsCall, registerRevokeTunnels],
  [closeTunnelCall, registerCloseTunnel],
  [revokeSharedServicesCall, registerRevokeSharedServices],
  [endSharedServiceCall, registerEndSharedService],
  [setAddingCall, registerSetAdding],
  [setOverlayCall, registerSetOverlay],
  [setRailHiddenCall, registerSetRailHidden],
  [getRailVisibleCall, registerGetRailVisible],
  [toggleRailCall, registerToggleRail],
  [setSettingsOpenCall, registerSetSettingsOpen],
  [setServerSettingsPaneCall, registerSetServerSettingsPane],
  [confirmLeaveServerSettingsCall, registerConfirmLeaveServerSettings],
  [updateSettingsCall, registerUpdateSettings],
  [updateClientPreferencesCall, registerUpdateClientPreferences],
  [getNativeEncoderReportCall, registerGetNativeEncoderReport],
  [cancelNativeEncoderBenchmarkCall, registerCancelNativeEncoderBenchmark],
  [openSettingsCall, registerOpenSettings],
  [togglePerformanceOverlayCall, registerTogglePerformanceOverlay],
  [toggleMenuBarCall, registerToggleMenuBar],
  [getUpdateStateCall, registerGetUpdateState],
  [checkForUpdatesCall, registerCheckForUpdates],
  [downloadUpdateCall, registerDownloadUpdate],
  [installUpdateCall, registerInstallUpdate],
  [getAppFolderCall, registerGetAppFolder],
  [openAppFolderCall, registerOpenAppFolder],
  [getLogsFolderCall, registerGetLogsFolder],
  [openLogsFolderCall, registerOpenLogsFolder],
  [exportDiagnosticsCall, registerExportDiagnostics],
  [answerSourcePickCall, registerAnswerSourcePick]
] as const;

type TRegisterIpcOptions = Omit<TIpcContext, 'isShell'> & {
  shellContents: WebContents;
};

const registerIpc = ({ shellContents, ...rest }: TRegisterIpcOptions) => {
  const shellUrl =
    process.env.ELECTRON_RENDERER_URL || getShellUrl('index.html');
  const context: TIpcContext = {
    ...rest,
    isShell: (sender) =>
      sender === shellContents && isTrustedShellUrl(shellUrl, sender.getURL())
  };

  for (const [, register] of IPC_ROUTES) {
    register(context);
  }
};

export { IPC_ROUTES, registerIpc };
