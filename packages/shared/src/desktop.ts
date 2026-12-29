import type {
  TClientPreferences,
  TClientPreferencesPatch
} from './client-preferences';
import type { TAppNotification, TNotificationTarget } from './notifications';
import type { TPluginTunnelInfo } from './plugins/tunnels';
import type {
  TSharedServiceJoin,
  TSharedServiceOffer,
  TSharedServicePort,
  TSharedServicesDirect
} from './shared-services';

export type TNativePreviewPacket = {
  captureId: string;
  codec: 'h264' | 'av1';
  timestamp: number;
  key: boolean;
  data: Uint8Array;
};

// Measured at the encoder, independent of the local preview.
export type TNativeCaptureStats = {
  captureId: string;
  codec: 'h264' | 'av1';
  encoder?: string;
  encodedFps: number;
  sentKbps: number;
};

export type TDesktopUnreadState = {
  count: number;
  mentioned: boolean;
};

export const DESKTOP_CONNECTION_STATES = [
  'connecting',
  'connected',
  'signed-out',
  'disconnected'
] as const;

export type TDesktopConnectionState =
  (typeof DESKTOP_CONNECTION_STATES)[number];

export type TDesktopHotkeyBinding = {
  actionId: string;
  combo: string;
};

export type TDesktopHotkeyPhase = 'down' | 'up';

// systemManaged: the desktop environment owns the keys (wayland), the user approves and
// changes them in its own settings
export type TDesktopHotkeyCapabilities = {
  keyUp: boolean;
  systemManaged: boolean;
};

export const DESKTOP_HOTKEY_ERROR_REASONS = [
  'unsupported',
  'needs-modifier',
  'taken',
  'declined'
] as const;

export type TDesktopHotkeyErrorReason =
  (typeof DESKTOP_HOTKEY_ERROR_REASONS)[number];

export type TDesktopHotkeyError = {
  actionId: string;
  reason: TDesktopHotkeyErrorReason;
};

export type TSourceLossState = {
  deadline: number;
  leagueWaiting: boolean;
  requiresReselect?: boolean;
};

export type TNativeSourceLoss = TSourceLossState & { captureId: string };

export type TLeagueCaptureTarget = {
  captureId: number;
  initialSourceId: string;
  previousRole?: 'client' | 'game';
  sourceId: string | null;
  sourceIds: string[];
  verified: boolean;
};

export const QUICK_STREAM_ACTION = 'core:quick-stream';

export type TQuickStreamProfile = {
  screenResolution:
    '2160p' | '1440p' | '1080p' | '720p' | '480p' | '360p' | '240p' | '144p';
  screenFramerate: number;
  screenCodec:
    | 'auto'
    | 'video/VP8'
    | 'video/VP9'
    | 'video/H264'
    | 'video/H264-high'
    | 'video/AV1';
  screenBitrate: number;
  screenContentHint: 'detail' | 'motion';
};

export type TQuickStreamWindowTarget = {
  mode?: 'window';
  sourceId: string;
  profile: TQuickStreamProfile;
  ticket: string;
  followLeague: boolean;
  applicationAudio?: boolean;
  nativeCapture?: boolean;
};

export type TQuickStreamTarget =
  | TQuickStreamWindowTarget
  | {
      mode: 'picker';
      profile: TQuickStreamProfile;
      ticket: string;
    };

export type TDesktopSettingsMode = 'account' | 'admin';

// What the settings of a server offer the signed-in user
export type TDesktopSettingsEntries = {
  canAdminister: boolean;
  plugins: { id: string; name: string }[];
};

export type TDesktopTunnelRequest = Omit<TPluginTunnelInfo, 'id'> & {
  pluginId: string;
  tunnelId: string;
  pluginName: string;
};

export type TDesktopTunnel = {
  pluginId: string;
  tunnelId: string;
  port: number;
  // the remembered port, while another program has it
  usualPort?: number;
  connections: number;
  // the last connection did not reach the service
  failed: boolean;
};

export type TDesktopTunnelTicket = { ticket: string; token: string };

export type TDesktopSharedServiceUser = { id: number; name: string };

export type TDesktopSharedServiceTarget = {
  serviceId: string;
  userId: number;
  userName: string;
  name: string;
  game?: string;
  ports: TSharedServicePort[];
  // connect directly when the person sharing allows it
  isDirectWanted?: boolean;
  // this page shows the ports of the connection, so they can differ from the shared ones
  canUseOtherPorts?: boolean;
};

export type TDesktopDirectConnection = {
  isWanted: boolean;
  // the other side allows it as well
  isOtherWilling: boolean;
  // through the server unless it is active
  status: 'off' | 'connecting' | 'active' | 'failed';
};

/** a service of somebody else that programs on this computer can reach right now */
export type TDesktopSharedServiceConnection = {
  serviceId: string;
  address: string;
  // those on this computer, in the order of the service. missing in older apps
  ports?: TSharedServicePort[];
  direct?: TDesktopDirectConnection;
  pingMs?: number;
};

export type TDesktopOwnSharedService = {
  serviceId: string;
  isDirectAllowed: boolean;
  directUserIds: number[];
};

export const DESKTOP_SHARED_SERVICE_RESULTS = [
  'connected',
  'denied',
  'ports-taken',
  'unreachable'
] as const;

export type TDesktopSharedServiceResult =
  (typeof DESKTOP_SHARED_SERVICE_RESULTS)[number];

/** what the app needs from the server. only the page is signed in, so it asks */
export type TDesktopSharedServiceRequest =
  | { type: 'share'; offer: TSharedServiceOffer }
  | { type: 'stop'; serviceId: string }
  | { type: 'connect'; serviceId: string }
  | { type: 'join'; connectionId: string };

export type TDesktopSharedServiceAnswer = {
  // of the new service or connection
  id?: string;
  ticket?: string;
  token?: string;
  error?: string;
};

export type TDesktopBridge = {
  // null when the user does not allow it. the ports are kept by the app
  openTunnel?: (
    request: TDesktopTunnelRequest
  ) => Promise<TDesktopTunnel | null>;
  closeTunnel?: (pluginId: string, tunnelId: string) => Promise<void>;
  onTunnels?: (listener: (tunnels: TDesktopTunnel[]) => void) => () => void;
  // the person decides in a window of the app what is shared
  openShareService?: (users: TDesktopSharedServiceUser[]) => Promise<void>;
  stopSharedService?: (serviceId: string) => Promise<void>;
  // the services the server still knows from this login, the app ends all others
  syncSharedServices?: (
    serviceIds: string[],
    direct?: TSharedServicesDirect
  ) => void;
  joinSharedService?: (join: TSharedServiceJoin) => void;
  connectSharedService?: (
    target: TDesktopSharedServiceTarget
  ) => Promise<TDesktopSharedServiceResult>;
  disconnectSharedService?: (serviceId: string) => Promise<void>;
  // for an own service or a connected one. the app asks before the first time and
  // resolves with whether it is on
  setDirectConnection?: (serviceId: string, isOn: boolean) => Promise<boolean>;
  onOwnSharedServices?: (
    listener: (services: TDesktopOwnSharedService[]) => void
  ) => () => void;
  onSharedServiceConnections?: (
    listener: (connections: TDesktopSharedServiceConnection[]) => void
  ) => () => void;
  onSharedServiceRequest?: (
    listener: (
      request: TDesktopSharedServiceRequest
    ) => Promise<TDesktopSharedServiceAnswer>
  ) => () => void;
  // asked for every connection of a local program
  onTunnelTicketRequest?: (
    listener: (
      pluginId: string,
      tunnelId: string
    ) => Promise<TDesktopTunnelTicket | null>
  ) => () => void;
  openServerSettings?: () => Promise<void>;
  closeServerSettings?: () => Promise<void>;
  setServerSettingsDirty?: (dirty: boolean) => void;
  getServerSettingsMode?: () => Promise<TDesktopSettingsMode | null>;
  onServerSettingsMode?: (
    listener: (mode: TDesktopSettingsMode | null) => void
  ) => () => void;
  onServerSettingsSection?: (
    listener: (section: string | null) => void
  ) => () => void;
  setServerSettingsEntries?: (entries: TDesktopSettingsEntries | null) => void;
  offerClientPreferences?: (preferences: TClientPreferences) => void;
  updateClientPreferences?: (patch: TClientPreferencesPatch) => void;
  onClientPreferences?: (
    listener: (preferences: TClientPreferences) => void
  ) => () => void;
  captureDiagnostics?: boolean;
  windowsObsSystemAudio?: boolean;
  automaticShareAudio?: boolean;
  quickStreamDirect?: boolean;
  prepareSourceSwitch?: () => Promise<boolean>;
  switchNativeCapture?: () => Promise<boolean>;
  getDefaultScreenShareEngine?: () => Promise<'obs' | 'chromium' | undefined>;
  prepareQuickStream?: (
    profile: TQuickStreamProfile,
    allowPicker?: true
  ) => Promise<TQuickStreamTarget | null>;
  startQuickNativeCapture?: (
    ticket: string,
    token: string,
    profile: import('./native-capture').TNativeCaptureSettingsProfile,
    codec: import('./native-capture').TNativeCaptureCodec,
    bitrate: number,
    audio: string
  ) => Promise<string>;
  stopQuickNativeCapture?: (captureId: string) => Promise<boolean>;
  verifyQuickStream?: (
    ticket: string,
    phase: 'before' | 'after'
  ) => Promise<boolean>;
  cancelQuickStream?: () => Promise<void>;
  getGlobalMediaPreferences?: () => Promise<
    import('./global-media-preferences').TDesktopMediaPreferencesPayload | null
  >;
  openMediaSettings?: () => Promise<void>;
  desktopSettingsInRail?: boolean;
  // Optional: old desktop apps and official clients keep bridge version 1.
  prepareLeagueCapture?: () => Promise<boolean>;
  getLeagueCaptureTarget?: (
    currentSourceId?: string
  ) => Promise<TLeagueCaptureTarget | null>;
  endLeagueCapture?: () => Promise<void>;
  // Informational UI state only; never grants permissions.
  setVibekordHandshake?: (confirmed: boolean) => void;
  // Experimental, optional for bridge v1 compatibility.
  nativeCaptureAvailable?: () => Promise<boolean>;
  getNativeSourceLoss?: () => Promise<TNativeSourceLoss | null>;
  actOnNativeSourceLoss?: (
    captureId: string,
    action: 'wait' | 'stop'
  ) => Promise<boolean>;
  // Reloads with the interface of the server instead of the app's own.
  useServerClient?: () => void;
  onNativePreviewPacket?: (
    listener: (packet: TNativePreviewPacket) => void
  ) => () => void;
  onNativeCaptureStats?: (
    listener: (stats: TNativeCaptureStats) => void
  ) => () => void;
  startNativeCapture?: (token: string) => Promise<void>;
  startNativeCaptureWithProfile?: (
    token: string,
    profile: import('./native-capture').TNativeCaptureProfile,
    codec: import('./native-capture').TNativeCaptureCodec
  ) => Promise<void>;
  startNativeCaptureWithBitrate?: (
    token: string,
    profile: import('./native-capture').TNativeCaptureProfile,
    codec: import('./native-capture').TNativeCaptureCodec,
    bitrate: number
  ) => Promise<void>;
  startNativeCaptureWithAudio?: (
    token: string,
    profile: import('./native-capture').TNativeCaptureProfile,
    codec: import('./native-capture').TNativeCaptureCodec,
    bitrate: number,
    audio: string
  ) => Promise<void>;
  startNativeCaptureWithSettings?: (
    token: string,
    profile: import('./native-capture').TNativeCaptureSettingsProfile,
    codec: import('./native-capture').TNativeCaptureCodec,
    bitrate: number,
    audio: string
  ) => Promise<void>;
  listNativeAudioApplications?: () => Promise<string[]>;
  stopNativeCapture?: () => Promise<void>;
  getServerListVisible: () => Promise<boolean>;
  onServerListVisibleChange: (
    listener: (visible: boolean) => void
  ) => () => void;
  toggleServerList: () => Promise<void>;
  openSettings: () => Promise<void>;
  setUnreadState: (state: TDesktopUnreadState) => void;
  setConnectionState: (state: TDesktopConnectionState) => void;
  setVoiceActive: (active: boolean) => void;
  startSystemAudio: () => Promise<boolean>;
  stopSystemAudio: () => Promise<void>;
  showNotification: (notification: TAppNotification) => void;
  setHotkeys: (
    bindings: TDesktopHotkeyBinding[]
  ) => Promise<TDesktopHotkeyError[]>;
  getHotkeyCapabilities: () => Promise<TDesktopHotkeyCapabilities>;
  onHotkey: (
    listener: (actionId: string, phase: TDesktopHotkeyPhase) => void
  ) => () => void;
  onHotkeyErrors: (
    listener: (errors: TDesktopHotkeyError[]) => void
  ) => () => void;
  onNotificationClick: (
    listener: (target: TNotificationTarget) => void
  ) => () => void;
};

// the upstream bridge contract stays available alongside the versioned fork media settings
export const LEGACY_DESKTOP_BRIDGE_VERSION = 1;
export const MEDIA_DESKTOP_BRIDGE_VERSION = 2;
export const PREVIEW_DESKTOP_BRIDGE_VERSION = 3;
export const QUICK_DESKTOP_BRIDGE_VERSION = 4;
export const SETTINGS_DESKTOP_BRIDGE_VERSION = 5;
export const SOURCE_LOSS_DESKTOP_BRIDGE_VERSION = 6;
export const DESKTOP_BRIDGE_VERSION = 7;

// this should NEVER change, it is how every client and desktop app of any version find
export type TDesktopEntry = {
  version: number;
  connect: (clientVersion: number) => TDesktopBridge | undefined;
};

// server-outdated: the server's client is older than the desktop app,
// app-outdated: the desktop app is older than the server's client
export const DESKTOP_MISMATCHES = ['server-outdated', 'app-outdated'] as const;

export type TDesktopMismatch = (typeof DESKTOP_MISMATCHES)[number];

export const getDesktopMismatch = (
  desktopVersion: number,
  clientVersion: number
): TDesktopMismatch | undefined => {
  if (clientVersion < desktopVersion) {
    return 'server-outdated';
  }

  if (clientVersion > desktopVersion) {
    return 'app-outdated';
  }

  return undefined;
};

export const DESKTOP_PROTOCOL = 'sharkord';

export const DESKTOP_ADD_SERVER_ACTION = 'add-server';

export const getDesktopAddServerLink = (serverUrl: string) =>
  `${DESKTOP_PROTOCOL}://${DESKTOP_ADD_SERVER_ACTION}?url=${encodeURIComponent(serverUrl)}`;
