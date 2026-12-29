import {
  DESKTOP_BRIDGE_VERSION,
  LEGACY_DESKTOP_BRIDGE_VERSION,
  MEDIA_DESKTOP_BRIDGE_VERSION,
  PREVIEW_DESKTOP_BRIDGE_VERSION,
  QUICK_DESKTOP_BRIDGE_VERSION,
  SETTINGS_DESKTOP_BRIDGE_VERSION,
  SOURCE_LOSS_DESKTOP_BRIDGE_VERSION,
  getDesktopMismatch,
  writeClientPreferences,
  type TClientPreferences,
  type TDesktopBridge,
  type TDesktopEntry,
  type TDesktopHotkeyError,
  type TDesktopHotkeyPhase,
  type TDesktopOwnSharedService,
  type TDesktopSharedServiceConnection,
  type TDesktopSharedServiceRequest,
  type TDesktopTunnel,
  type TNativeCaptureStats,
  type TNativePreviewPacket,
  type TNotificationTarget
} from '@sharkord/shared';
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { BridgeChannel } from '../shared/bridge-channels';
import type { TBundledClientEntry } from '../shared/bundled-client';
import { installBundledClient } from './install-bundled-client';
import {
  installLocalScreenCapture,
  type TLocalCaptureApi
} from './install-local-screen-capture';

const bundledClient = ipcRenderer.sendSync(
  BridgeChannel.GET_BUNDLED_CLIENT,
  window.location.href
) as {
  entry: TBundledClientEntry;
  preferences: TClientPreferences | null;
} | null;

if (bundledClient) {
  // before the client reads them
  if (bundledClient.preferences)
    writeClientPreferences(window.localStorage, bundledClient.preferences);

  installBundledClient(bundledClient.entry);
}

let mediaBridgeVersion: number = LEGACY_DESKTOP_BRIDGE_VERSION;

const bridge: TDesktopBridge = {
  captureDiagnostics: process.argv.includes('--vibekord-capture-debug'),
  windowsObsSystemAudio: process.platform === 'win32',
  getDefaultScreenShareEngine: () =>
    ipcRenderer.invoke(BridgeChannel.GET_SCREEN_SHARE_ENGINE),
  prepareQuickStream: (profile, allowPicker) =>
    ipcRenderer.invoke(
      BridgeChannel.PREPARE_QUICK_STREAM,
      profile,
      allowPicker
    ),
  startQuickNativeCapture: (ticket, token, profile, codec, bitrate, audio) =>
    ipcRenderer.invoke(
      BridgeChannel.START_NATIVE_CAPTURE,
      token,
      profile,
      codec,
      bitrate,
      audio,
      ticket
    ),
  stopQuickNativeCapture: (captureId) =>
    ipcRenderer.invoke(BridgeChannel.STOP_NATIVE_CAPTURE, captureId),
  verifyQuickStream: (ticket, phase) =>
    ipcRenderer.invoke(BridgeChannel.VERIFY_QUICK_STREAM, ticket, phase),
  cancelQuickStream: () =>
    ipcRenderer.invoke(BridgeChannel.CANCEL_QUICK_STREAM),
  prepareLeagueCapture: () =>
    ipcRenderer.invoke(BridgeChannel.PREPARE_LEAGUE_CAPTURE),
  getLeagueCaptureTarget: (currentSourceId) =>
    ipcRenderer.invoke(
      BridgeChannel.GET_LEAGUE_CAPTURE_TARGET,
      currentSourceId
    ),
  endLeagueCapture: () => ipcRenderer.invoke(BridgeChannel.END_LEAGUE_CAPTURE),
  offerClientPreferences: (preferences) =>
    ipcRenderer.send(BridgeChannel.OFFER_CLIENT_PREFERENCES, preferences),
  updateClientPreferences: (patch) =>
    ipcRenderer.send(BridgeChannel.UPDATE_CLIENT_PREFERENCES, patch),
  onClientPreferences: (listener) => {
    const receive = (
      _event: IpcRendererEvent,
      preferences: TClientPreferences
    ) => listener(preferences);
    ipcRenderer.on(BridgeChannel.CLIENT_PREFERENCES_CHANGED, receive);
    return () =>
      ipcRenderer.removeListener(
        BridgeChannel.CLIENT_PREFERENCES_CHANGED,
        receive
      );
  },
  setServerSettingsEntries: (entries) =>
    ipcRenderer.send(BridgeChannel.SET_SERVER_SETTINGS_ENTRIES, entries),
  onServerSettingsSection: (listener) => {
    let current = true;
    const receive = (_event: IpcRendererEvent, section: string | null) => {
      current = false;
      listener(section);
    };
    ipcRenderer.on(BridgeChannel.SERVER_SETTINGS_SECTION_CHANGED, receive);
    // the pane may already be open when the client starts
    ipcRenderer
      .invoke(BridgeChannel.SERVER_SETTINGS_SECTION_CHANGED)
      .then((section: string | null) => {
        if (current) listener(section);
      })
      .catch(() => {});
    return () => {
      current = false;
      ipcRenderer.removeListener(
        BridgeChannel.SERVER_SETTINGS_SECTION_CHANGED,
        receive
      );
    };
  },
  useServerClient: () => ipcRenderer.send(BridgeChannel.USE_SERVER_CLIENT),
  onNativePreviewPacket: (listener) => {
    if (mediaBridgeVersion < PREVIEW_DESKTOP_BRIDGE_VERSION) return () => {};
    const receive = (_event: IpcRendererEvent, packet: TNativePreviewPacket) =>
      listener(packet);
    ipcRenderer.on(BridgeChannel.NATIVE_PREVIEW_PACKET, receive);
    return () =>
      ipcRenderer.removeListener(BridgeChannel.NATIVE_PREVIEW_PACKET, receive);
  },
  onNativeCaptureStats: (listener) => {
    if (mediaBridgeVersion < PREVIEW_DESKTOP_BRIDGE_VERSION) return () => {};
    const receive = (_event: IpcRendererEvent, stats: TNativeCaptureStats) =>
      listener(stats);
    ipcRenderer.on(BridgeChannel.NATIVE_CAPTURE_STATS, receive);
    return () =>
      ipcRenderer.removeListener(BridgeChannel.NATIVE_CAPTURE_STATS, receive);
  },
  nativeCaptureAvailable: () =>
    ipcRenderer.invoke(BridgeChannel.NATIVE_CAPTURE_AVAILABLE),
  startNativeCapture: (token) =>
    ipcRenderer.invoke(BridgeChannel.START_NATIVE_CAPTURE, token),
  startNativeCaptureWithProfile: (token, profile, codec) =>
    ipcRenderer.invoke(
      BridgeChannel.START_NATIVE_CAPTURE,
      token,
      profile,
      codec
    ),
  startNativeCaptureWithBitrate: (token, profile, codec, bitrate) =>
    ipcRenderer.invoke(
      BridgeChannel.START_NATIVE_CAPTURE,
      token,
      profile,
      codec,
      bitrate
    ),
  startNativeCaptureWithAudio: (token, profile, codec, bitrate, audio) =>
    ipcRenderer.invoke(
      BridgeChannel.START_NATIVE_CAPTURE,
      token,
      profile,
      codec,
      bitrate,
      audio
    ),
  startNativeCaptureWithSettings: (token, profile, codec, bitrate, audio) =>
    ipcRenderer.invoke(
      BridgeChannel.START_NATIVE_CAPTURE,
      token,
      profile,
      codec,
      bitrate,
      audio
    ),
  listNativeAudioApplications: () =>
    ipcRenderer.invoke(BridgeChannel.LIST_NATIVE_AUDIO),
  stopNativeCapture: () =>
    ipcRenderer.invoke(BridgeChannel.STOP_NATIVE_CAPTURE),
  getGlobalMediaPreferences: () =>
    ipcRenderer.invoke(BridgeChannel.GET_GLOBAL_MEDIA, mediaBridgeVersion),
  openMediaSettings: () =>
    ipcRenderer.invoke(BridgeChannel.OPEN_MEDIA_SETTINGS),
  desktopSettingsInRail: true,
  getServerListVisible: () =>
    ipcRenderer.invoke(BridgeChannel.GET_RAIL_VISIBLE),
  onServerListVisibleChange: (listener) => {
    const handler = (_event: IpcRendererEvent, visible: boolean) => {
      listener(visible);
    };

    ipcRenderer.on(BridgeChannel.RAIL_VISIBLE_CHANGED, handler);

    return () => {
      ipcRenderer.removeListener(BridgeChannel.RAIL_VISIBLE_CHANGED, handler);
    };
  },
  toggleServerList: () => ipcRenderer.invoke(BridgeChannel.TOGGLE_RAIL),
  openSettings: () => ipcRenderer.invoke(BridgeChannel.OPEN_SETTINGS),
  setUnreadState: (state) => {
    ipcRenderer.send(BridgeChannel.SET_UNREAD, state);
  },
  setConnectionState: (state) => {
    ipcRenderer.send(BridgeChannel.SET_CONNECTION_STATE, state);
  },
  setVibekordHandshake: (confirmed) => {
    ipcRenderer.send(BridgeChannel.SET_VIBE_HANDSHAKE, confirmed);
  },
  setVoiceActive: (active) => {
    ipcRenderer.send(BridgeChannel.SET_VOICE_ACTIVE, active);
  },
  startSystemAudio: () => ipcRenderer.invoke(BridgeChannel.START_SYSTEM_AUDIO),
  stopSystemAudio: () => ipcRenderer.invoke(BridgeChannel.STOP_SYSTEM_AUDIO),
  setHotkeys: (bindings) =>
    ipcRenderer.invoke(BridgeChannel.SET_HOTKEYS, bindings),
  getHotkeyCapabilities: () =>
    ipcRenderer.invoke(BridgeChannel.GET_HOTKEY_CAPABILITIES),
  onHotkey: (listener) => {
    const handler = (
      _event: IpcRendererEvent,
      actionId: string,
      phase: TDesktopHotkeyPhase
    ) => {
      listener(actionId, phase);
    };

    ipcRenderer.on(BridgeChannel.HOTKEY_PRESSED, handler);

    return () => {
      ipcRenderer.removeListener(BridgeChannel.HOTKEY_PRESSED, handler);
    };
  },
  onHotkeyErrors: (listener) => {
    const handler = (
      _event: IpcRendererEvent,
      errors: TDesktopHotkeyError[]
    ) => {
      listener(errors);
    };

    ipcRenderer.on(BridgeChannel.HOTKEY_ERRORS, handler);

    return () => {
      ipcRenderer.removeListener(BridgeChannel.HOTKEY_ERRORS, handler);
    };
  },
  showNotification: (notification) => {
    ipcRenderer.send(BridgeChannel.SHOW_NOTIFICATION, notification);
  },
  onNotificationClick: (listener) => {
    const handler = (_event: IpcRendererEvent, target: TNotificationTarget) => {
      listener(target);
    };

    ipcRenderer.on(BridgeChannel.NOTIFICATION_CLICKED, handler);

    return () => {
      ipcRenderer.removeListener(BridgeChannel.NOTIFICATION_CLICKED, handler);
    };
  }
};

const tunnelBridge: Pick<
  TDesktopBridge,
  'openTunnel' | 'closeTunnel' | 'onTunnels' | 'onTunnelTicketRequest'
> = {
  openTunnel: (request) =>
    ipcRenderer.invoke(BridgeChannel.OPEN_TUNNEL, request),
  closeTunnel: (pluginId, tunnelId) =>
    ipcRenderer.invoke(BridgeChannel.CLOSE_TUNNEL, pluginId, tunnelId),
  onTunnels: (listener) => {
    const receive = (_event: IpcRendererEvent, tunnels: TDesktopTunnel[]) =>
      listener(tunnels);

    ipcRenderer.on(BridgeChannel.TUNNELS_CHANGED, receive);

    return () => {
      ipcRenderer.removeListener(BridgeChannel.TUNNELS_CHANGED, receive);
    };
  },
  onTunnelTicketRequest: (listener) => {
    const receive = (
      _event: IpcRendererEvent,
      requestId: string,
      pluginId: string,
      tunnelId: string
    ) => {
      listener(pluginId, tunnelId)
        .catch(() => null)
        .then((ticket) =>
          ipcRenderer.send(BridgeChannel.TUNNEL_TICKET, requestId, ticket)
        );
    };

    ipcRenderer.on(BridgeChannel.TUNNEL_TICKET, receive);

    return () => {
      ipcRenderer.removeListener(BridgeChannel.TUNNEL_TICKET, receive);
    };
  }
};

// a page that acts on its own cannot make the app ask the person
const assertUserAction = () => {
  if (!navigator.userActivation.isActive) {
    throw new Error('This needs a click or a key press');
  }
};

const sharedServicesBridge: Pick<
  TDesktopBridge,
  | 'openShareService'
  | 'stopSharedService'
  | 'syncSharedServices'
  | 'joinSharedService'
  | 'connectSharedService'
  | 'disconnectSharedService'
  | 'setDirectConnection'
  | 'onOwnSharedServices'
  | 'onSharedServiceConnections'
  | 'onSharedServiceRequest'
> = {
  openShareService: async (users) => {
    assertUserAction();
    await ipcRenderer.invoke(BridgeChannel.OPEN_SHARE_SERVICE, users);
  },
  stopSharedService: (serviceId) =>
    ipcRenderer.invoke(BridgeChannel.STOP_SHARED_SERVICE, serviceId),
  syncSharedServices: (serviceIds, direct) => {
    ipcRenderer.send(BridgeChannel.SYNC_SHARED_SERVICES, serviceIds, direct);
  },
  joinSharedService: (join) => {
    ipcRenderer.send(BridgeChannel.JOIN_SHARED_SERVICE, join);
  },
  connectSharedService: async (target) => {
    assertUserAction();

    return ipcRenderer.invoke(BridgeChannel.CONNECT_SHARED_SERVICE, target);
  },
  disconnectSharedService: (serviceId) =>
    ipcRenderer.invoke(BridgeChannel.DISCONNECT_SHARED_SERVICE, serviceId),
  setDirectConnection: async (serviceId, isOn) => {
    if (isOn) assertUserAction();

    return ipcRenderer.invoke(
      BridgeChannel.SET_DIRECT_CONNECTION,
      serviceId,
      isOn
    );
  },
  onOwnSharedServices: (listener) => {
    const receive = (
      _event: IpcRendererEvent,
      services: TDesktopOwnSharedService[]
    ) => listener(services);

    ipcRenderer.on(BridgeChannel.OWN_SHARED_SERVICES_CHANGED, receive);

    return () => {
      ipcRenderer.removeListener(
        BridgeChannel.OWN_SHARED_SERVICES_CHANGED,
        receive
      );
    };
  },
  onSharedServiceConnections: (listener) => {
    const receive = (
      _event: IpcRendererEvent,
      connections: TDesktopSharedServiceConnection[]
    ) => listener(connections);

    ipcRenderer.on(BridgeChannel.SHARED_SERVICE_CONNECTIONS_CHANGED, receive);

    return () => {
      ipcRenderer.removeListener(
        BridgeChannel.SHARED_SERVICE_CONNECTIONS_CHANGED,
        receive
      );
    };
  },
  onSharedServiceRequest: (listener) => {
    const receive = (
      _event: IpcRendererEvent,
      requestId: string,
      request: TDesktopSharedServiceRequest
    ) => {
      listener(request)
        .catch(() => ({}))
        .then((answer) =>
          ipcRenderer.send(
            BridgeChannel.SHARED_SERVICE_REQUEST,
            requestId,
            answer
          )
        );
    };

    ipcRenderer.on(BridgeChannel.SHARED_SERVICE_REQUEST, receive);

    return () => {
      ipcRenderer.removeListener(BridgeChannel.SHARED_SERVICE_REQUEST, receive);
    };
  }
};

let isClaimed = false;

const entry: TDesktopEntry = {
  version: DESKTOP_BRIDGE_VERSION,
  connect: (clientVersion) => {
    if (isClaimed || !Number.isInteger(clientVersion)) {
      return undefined;
    }

    isClaimed = true;

    // upstream clients can still claim the original bridge contract
    const mismatch =
      clientVersion === LEGACY_DESKTOP_BRIDGE_VERSION ||
      clientVersion === MEDIA_DESKTOP_BRIDGE_VERSION ||
      clientVersion === PREVIEW_DESKTOP_BRIDGE_VERSION ||
      clientVersion === QUICK_DESKTOP_BRIDGE_VERSION ||
      clientVersion === SETTINGS_DESKTOP_BRIDGE_VERSION ||
      clientVersion === SOURCE_LOSS_DESKTOP_BRIDGE_VERSION
        ? undefined
        : getDesktopMismatch(DESKTOP_BRIDGE_VERSION, clientVersion);

    if (mismatch) {
      ipcRenderer.send(BridgeChannel.CLIENT_MISMATCH, mismatch);

      return undefined;
    }

    mediaBridgeVersion = clientVersion;
    ipcRenderer.send(BridgeChannel.CLIENT_CONNECTED);

    return clientVersion >= SETTINGS_DESKTOP_BRIDGE_VERSION
      ? {
          ...bridge,
          ...(clientVersion >= DESKTOP_BRIDGE_VERSION
            ? { ...tunnelBridge, ...sharedServicesBridge }
            : {}),
          ...(clientVersion >= SOURCE_LOSS_DESKTOP_BRIDGE_VERSION
            ? {
                getNativeSourceLoss: () =>
                  ipcRenderer.invoke(BridgeChannel.GET_NATIVE_SOURCE_LOSS),
                actOnNativeSourceLoss: (
                  captureId: string,
                  action: 'wait' | 'stop'
                ) =>
                  ipcRenderer.invoke(
                    BridgeChannel.ACT_ON_NATIVE_SOURCE_LOSS,
                    captureId,
                    action
                  )
              }
            : {}),
          openServerSettings: () =>
            ipcRenderer.invoke(BridgeChannel.OPEN_SERVER_SETTINGS),
          closeServerSettings: () =>
            ipcRenderer.invoke(BridgeChannel.CLOSE_SERVER_SETTINGS),
          setServerSettingsDirty: (dirty) => {
            ipcRenderer.send(BridgeChannel.SET_SERVER_SETTINGS_DIRTY, dirty);
          },
          getServerSettingsMode: () =>
            ipcRenderer.invoke(BridgeChannel.GET_SERVER_SETTINGS_MODE),
          onServerSettingsMode: (listener) => {
            const handler = (
              _event: IpcRendererEvent,
              mode: Parameters<typeof listener>[0]
            ) => listener(mode);
            ipcRenderer.on(BridgeChannel.SERVER_SETTINGS_MODE_CHANGED, handler);
            return () => {
              ipcRenderer.removeListener(
                BridgeChannel.SERVER_SETTINGS_MODE_CHANGED,
                handler
              );
            };
          },
          automaticShareAudio: true,
          quickStreamDirect: true,
          prepareSourceSwitch: () =>
            ipcRenderer.invoke(BridgeChannel.PREPARE_SOURCE_SWITCH),
          ...(['win32', 'linux'].includes(process.platform)
            ? {
                switchNativeCapture: () =>
                  ipcRenderer.invoke(BridgeChannel.SWITCH_NATIVE_CAPTURE)
              }
            : {})
        }
      : bridge;
  }
};

contextBridge.exposeInMainWorld('sharkordDesktop', entry);

if (process.platform === 'win32' || process.platform === 'linux') {
  const localCapture: TLocalCaptureApi = {
    start: () => ipcRenderer.invoke(BridgeChannel.START_LOCAL_SCREEN_CAPTURE),
    stop: (captureId) =>
      ipcRenderer.invoke(BridgeChannel.STOP_NATIVE_CAPTURE, captureId),
    onPacket: (listener) => {
      const receive = (
        _event: IpcRendererEvent,
        packet: TNativePreviewPacket
      ) => listener(packet);
      ipcRenderer.on(BridgeChannel.LOCAL_SCREEN_PACKET, receive);
      return () => {
        ipcRenderer.removeListener(BridgeChannel.LOCAL_SCREEN_PACKET, receive);
      };
    },
    onEnded: (listener) => {
      const receive = (_event: IpcRendererEvent, captureId: string) =>
        listener(captureId);
      ipcRenderer.on(BridgeChannel.LOCAL_SCREEN_ENDED, receive);
      return () => {
        ipcRenderer.removeListener(BridgeChannel.LOCAL_SCREEN_ENDED, receive);
      };
    }
  };
  contextBridge.exposeInMainWorld('vibekordLocalCapture', localCapture);
  contextBridge.executeInMainWorld({ func: installLocalScreenCapture });
}
