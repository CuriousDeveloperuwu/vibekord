import {
  createDefaultGlobalMediaPreferences,
  desktopMediaForServer,
  LANGUAGE_PREFERENCE,
  nativeCaptureSettings,
  THEME_PREFERENCE
} from '@sharkord/shared';
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  Menu,
  nativeImage,
  net
} from 'electron';
import path from 'path';
import { detectLanguage } from '../shared/detect-language';
// unpacked from the asar, the tray, notifications and the linux icon copy read it from disk
import icon from '../../build/icon.png?asset&asarUnpack';
import { APP_ID, IpcChannel } from '../shared/constants';
import type { TServer } from '../shared/types';
import { createPerformanceOverlay } from './advanced/performance-overlay';
import {
  confirmAndResetApp,
  wipeUserDataIfRequested
} from './advanced/reset-app';
import { getAppFolder, openAppFolder } from './app-folder/open-app-folder';
import { findDeepLink, parseDeepLink } from './deep-links/parse-deep-link';
import { registerProtocol } from './deep-links/register-protocol';
import { setActiveHotkeyServer } from './hotkeys/global-hotkeys';
import { i18n, initI18n } from './i18n';
import { registerIpc } from './ipc/register-ipc';
import { exportDiagnostics } from './logs/export-diagnostics';
import {
  getLogsFolder,
  initLogger,
  setDiagnosticLogLevel
} from './logs/logger';
import { openLogsFolder } from './logs/open-logs-folder';
import { buildAppMenu, getAppMenuKey } from './menu/app-menu';
import { configureNativeCapturePrewarm } from './screen-share/native-capture';
import { createSourcePicker } from './screen-share/source-picker';
import { confirmDirectConnections } from './servers/confirm-direct-connections';
import { confirmExternalLink } from './servers/confirm-external-link';
import { confirmMediaAccess } from './servers/confirm-media-access';
import { confirmRemoveServer } from './servers/confirm-remove-server';
import { confirmSharedServices } from './servers/confirm-shared-services';
import { confirmTunnels } from './servers/confirm-tunnels';
import { createServerController } from './servers/server-controller';
import { createServerIcon } from './servers/server-icon';
import { STORE_FILE_NAME } from './servers/server-store';
import { readOpenPorts } from './shared-services/detect-services';
import { createDirectPeers } from './shared-services/direct-peers';
import { createShareWindow } from './shared-services/share-window';
import { applyGpuEncodingSetting } from './startup/apply-gpu-encoding-setting';
import { enableChromiumFeatures } from './startup/enable-chromium-features';
import { setAutoStart, wasLaunchedAtLogin } from './startup/set-auto-start';
import {
  handleShellProtocol,
  registerShellScheme
} from './startup/shell-protocol';
import { writeDesktopEntry } from './startup/write-desktop-entry';
import { createTray, type TAppTray } from './tray/create-tray';
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateState,
  installUpdate,
  onUpdateStateChange,
  setAutoUpdateEnabled,
  setReceiveReleaseCandidates,
  startAutoUpdater
} from './updater/auto-updater';
import { createServerViews } from './views/server-views';
import { createShellView } from './views/shell-view';

const hasTray = process.platform !== 'darwin';

// kept at module level so the tray is not garbage collected
let tray: TAppTray | undefined;
let isQuitting = false;

let handleDeepLink: ((link: string) => void) | undefined;
let pendingDeepLink = findDeepLink(process.argv);

const getStorePath = () => path.join(app.getPath('userData'), STORE_FILE_NAME);

const createWindow = () => {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 500,
    backgroundColor: '#1a1a1a',
    title: 'Vibekord',
    icon,
    show: false
  });

  win.setMenuBarVisibility(false);

  return win;
};

const start = () => {
  const win = createWindow();
  const shellView = createShellView();

  const sourcePicker = createSourcePicker(shellView.webContents, (open) =>
    controller.setSourcePickerOpen(open)
  );

  const shareWindow = createShareWindow(
    win,
    () => {
      const { settings } = controller.getState();

      return {
        language: settings.clientPreferences?.[LANGUAGE_PREFERENCE],
        theme: settings.clientPreferences?.[THEME_PREFERENCE]
      };
    },
    {
      get: (serverId) => controller.getSavedServices(serverId),
      save: (serverId, service) => controller.saveService(serverId, service),
      remove: (serverId, id) => controller.removeSavedService(serverId, id)
    }
  );

  const views = createServerViews(win, shellView, {
    onChange: () => controller.notify(),
    onIconChange: (serverId) => controller.refresh(serverId),
    onNotificationClick: (serverId) => {
      showWindow();
      controller.select(serverId);
    },
    isMediaAllowed: (serverId) => controller.isMediaAllowed(serverId),
    getGlobalMediaPreferences: (serverId, microphoneLabels) => {
      const { servers, settings } = controller.getState();
      if (!servers.some((server) => server.id === serverId)) return null;
      return desktopMediaForServer(
        settings.globalMedia,
        controller.isMediaAllowed(serverId),
        microphoneLabels
      );
    },
    onOpenServerSettings: () =>
      controller.setSettingsOpen(true, 'server', 'admin'),
    onCloseServerSettings: () => controller.setSettingsOpen(false),
    getClientPreferences: () => controller.getClientPreferences(),
    onClientPreferencesOffer: (serverId, preferences) =>
      controller.offerClientPreferences(serverId, preferences),
    onClientPreferencesUpdate: (serverId, patch) =>
      controller.updateClientPreferences(patch, serverId),
    onOpenMediaSettings: () => controller.setSettingsOpen(true, 'voice-audio'),
    requestMediaAccess: (server, scope) =>
      confirmMediaAccess(win, controller, server, scope),
    requestExternalLink: (server, url) =>
      confirmExternalLink(win, controller, server, url),
    tunnelAccess: {
      confirm: (server, request, port) =>
        confirmTunnels(win, controller, server, request, port),
      getPort: (key) => controller.getTunnelPort(key),
      getReservedPorts: (key) => controller.getReservedTunnelPorts(key),
      rememberPort: (key, port) => controller.rememberTunnelPort(key, port)
    },
    sharedServicesAccess: {
      openShareWindow: shareWindow.open,
      closeShareWindow: shareWindow.close,
      confirm: (server, target) =>
        confirmSharedServices(win, controller, server, target),
      confirmDirect: (server) =>
        confirmDirectConnections(win, controller, server),
      openDirectPeer: createDirectPeers(),
      getAddress: (key) => controller.getSharedServiceAddress(key),
      getPorts: (service) => controller.getSharedServicePorts(service),
      getReservedAddresses: (key) =>
        controller.getReservedServiceAddresses(key),
      rememberAddress: (key, address) =>
        controller.rememberSharedServiceAddress(key, address),
      readOpenPorts
    },
    pickSource: sourcePicker.pick,
    pickAudio: sourcePicker.pickAudio,
    getDefaultScreenShareEngine: () =>
      controller.getState().settings.screenShareEngine ??
      (process.platform === 'win32' ? 'chromium' : undefined),
    getNativeEncoderBackend: () =>
      controller.getState().settings.nativeEncoderBackend ?? 'auto',
    shouldCaptureAllAudioOutputs: () => {
      const { settings } = controller.getState();

      return settings.captureAllAudioOutputs;
    }
  });

  const performanceOverlay = createPerformanceOverlay(win);

  const toggleMenuBar = () => {
    win.setMenuBarVisibility(!win.isMenuBarVisible());
  };

  const showWindow = () => {
    if (win.isMinimized()) {
      win.restore();
    }

    win.show();
    win.focus();
  };

  if (hasTray) {
    tray = createTray(icon, showWindow);
  }

  win.on('close', (event) => {
    const { settings: current } = controller.getState();

    if (isQuitting || (hasTray && !current.closeToTray)) {
      return;
    }

    event.preventDefault();
    win.hide();
  });

  app.on('activate', showWindow);

  const selectServerIcon = createServerIcon({
    fallback: nativeImage.createFromPath(icon),
    apply: (image) => {
      tray?.setIcon(image);
      win.setIcon(image);
    }
  });

  let appliedAutoStart: boolean | undefined;
  let appliedAutoUpdate: boolean | undefined;
  let appliedMenuKey: string | undefined;
  let warmedVoiceServer: string | null = null;
  let appliedLanguage: string | undefined;

  const controller = createServerController(
    getStorePath(),
    views,
    (state) => {
      setDiagnosticLogLevel(state.settings.diagnosticLogLevel ?? 'info');
      shellView.webContents.send(IpcChannel.STATE_CHANGED, state);

      tray?.setUnread(state.unread);
      const voiceServer = views.getVoiceServerId();
      setActiveHotkeyServer(voiceServer ?? state.selectedId);
      const screen = (
        state.settings.globalMedia ?? createDefaultGlobalMediaPreferences()
      ).devices;
      const profile = nativeCaptureSettings({
        ...screen,
        screenCodec:
          screen.screenCodec === 'video/AV1' ? 'video/AV1' : 'video/H264',
        screenBitrate: Math.max(500, screen.screenBitrate)
      })?.profile;
      configureNativeCapturePrewarm(
        (state.settings.screenShareEngine ??
          (process.platform === 'linux' ? 'obs' : 'chromium')) === 'obs'
          ? profile
          : undefined,
        !!voiceServer && voiceServer !== warmedVoiceServer
      );
      warmedVoiceServer = voiceServer;

      if (hasTray) {
        const iconServer = state.settings.dynamicTrayIcon
          ? state.servers.find(({ id }) => id === state.selectedId)
          : undefined;

        selectServerIcon(iconServer);
      }

      if (state.settings.autoStart !== appliedAutoStart) {
        appliedAutoStart = state.settings.autoStart;

        setAutoStart(appliedAutoStart);
      }

      if (state.settings.autoUpdate !== appliedAutoUpdate) {
        appliedAutoUpdate = state.settings.autoUpdate;

        setAutoUpdateEnabled(appliedAutoUpdate);
      }

      setReceiveReleaseCandidates(state.settings.receiveReleaseCandidates);

      const language =
        state.settings.clientPreferences?.[LANGUAGE_PREFERENCE] ??
        detectLanguage([app.getLocale()]);

      if (language !== appliedLanguage) {
        appliedLanguage = language;

        if (language !== i18n.language) {
          i18n
            .changeLanguage(language)
            .then(() => {
              appliedMenuKey = undefined;
              controller.notify();
            })
            .catch(console.error);
        }
      }

      const menuKey = getAppMenuKey(state);

      if (menuKey !== appliedMenuKey) {
        appliedMenuKey = menuKey;

        Menu.setApplicationMenu(
          buildAppMenu({
            state,
            controller,
            toggleMenuBar,
            requestRemove,
            togglePerformanceOverlay: performanceOverlay.toggle,
            resetApp: () => confirmAndResetApp(win, controller)
          })
        );
      }
    },
    net.fetch,
    () =>
      dialog.showMessageBoxSync(win, {
        type: 'warning',
        message: i18n.t('settings.discardTitle'),
        buttons: [i18n.t('cancel'), i18n.t('settings.discard')],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      }) === 1
  );

  const requestRemove = (server: TServer) =>
    confirmRemoveServer(win, controller, server);

  registerIpc({
    controller,
    requestRemove,
    togglePerformanceOverlay: performanceOverlay.toggle,
    toggleMenuBar,
    getAppFolder,
    openAppFolder,
    getLogsFolder,
    openLogsFolder,
    exportDiagnostics: () => exportDiagnostics(win),
    updater: {
      getState: getUpdateState,
      check: checkForUpdates,
      download: downloadUpdate,
      install: installUpdate
    },
    sourcePicker,
    shellContents: shellView.webContents
  });

  onUpdateStateChange((state) => {
    shellView.webContents.send(IpcChannel.UPDATE_STATE_CHANGED, state);
  });

  shellView.webContents.on('did-start-loading', () => {
    controller.setOverlay(false);
    sourcePicker.cancel();
  });

  controller.sync();

  const { settings } = controller.getState();

  const startsHidden =
    hasTray &&
    settings.closeToTray &&
    settings.startToTray &&
    wasLaunchedAtLogin();

  if (!startsHidden) {
    win.show();
  }

  if (settings.connectAllOnStartup) {
    controller.loadAll();
  }

  startAutoUpdater({
    onOpenUpdates: () => {
      showWindow();

      controller.setSettingsOpen(true, 'updates');
    }
  });

  handleDeepLink = (link) => {
    const deepLink = parseDeepLink(link);

    if (!deepLink) {
      return;
    }

    showWindow();
    controller.openAddServer(deepLink.serverUrl);
  };

  if (pendingDeepLink) {
    handleDeepLink(pendingDeepLink);

    pendingDeepLink = undefined;
  }

  app.on('second-instance', (_event, argv) => {
    showWindow();

    const link = findDeepLink(argv);

    if (link && handleDeepLink) {
      handleDeepLink(link);
    }
  });
};

registerShellScheme();
wipeUserDataIfRequested();
enableChromiumFeatures(getStorePath());
applyGpuEncodingSetting(getStorePath());

const hasLock = app.requestSingleInstanceLock();

if (hasLock) {
  initLogger();
  registerProtocol();

  // Feature status is available after Chromium initializes its GPU process.
  app.on('gpu-info-update', () => {
    console.info('[GPU] Chromium feature status', {
      platform: process.platform,
      hardwareAccelerationEnabled: app.isHardwareAccelerationEnabled(),
      features: app.getGPUFeatureStatus()
    });
  });

  // macos delivers links through this event, also before the app is ready
  app.on('open-url', (event, link) => {
    event.preventDefault();

    if (handleDeepLink) {
      handleDeepLink(link);

      return;
    }

    pendingDeepLink = link;
  });

  app.on('ready', async () => {
    if (process.platform === 'win32') {
      app.setAppUserModelId(APP_ID);
    }

    // a packaged mac app gets its icon from the bundle, this covers dev runs
    if (process.platform === 'darwin') {
      app.dock?.setIcon(icon);
    }

    writeDesktopEntry(icon);
    handleShellProtocol();

    await initI18n();

    start();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    tray?.destroy();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => app.quit());
} else {
  app.quit();
}
