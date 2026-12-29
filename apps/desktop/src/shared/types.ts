import type {
  TClientPreferencesPatch,
  TDesktopConnectionState,
  TDesktopMismatch,
  TDesktopSettingsEntries,
  TDesktopSettingsMode,
  TDesktopTunnel,
  TDesktopUnreadState
} from '@sharkord/shared';
import type { TDesktopSettings } from './desktop-settings';
import type {
  TNativeEncoderBenchmarkRequest,
  TNativeEncoderReport
} from './native-encoder';

type TServer = {
  id: string;
  name: string;
  url: string;
  iconUrl: string | null;
};

type TAllowedLinkScheme = {
  serverId: string;
  protocol: string;
};

type TActiveTunnel = TDesktopTunnel & {
  serverId: string;
  pluginName: string;
  name: string;
};

type TServerStatus =
  'idle' | 'loading' | 'error' | TDesktopConnectionState | TDesktopMismatch;

type TSettingsTab =
  | 'general'
  | 'voice-audio'
  | 'camera-streaming'
  | 'streaming'
  | 'shortcuts'
  | 'server'
  | 'updates';

type TServerSettingsPane = {
  id: string;
  mode: TDesktopSettingsMode;
  // one entry of the account settings, null for the interface with its own list
  section: string | null;
  bounds: { x: number; y: number; width: number; height: number };
};

type TServersState = {
  servers: TServer[];
  selectedId: string | null;
  adding: boolean;
  pendingAddress: string | null;
  settingsOpen: boolean;
  settingsTab: TSettingsTab;
  settingsRequest: number;
  settingsMode: TDesktopSettingsMode;
  settings: TDesktopSettings;
  railVisible: boolean;
  railLocked: boolean;
  unread: Record<string, TDesktopUnreadState>;
  vibekordServers?: string[];
  statuses: Record<string, TServerStatus>;
  settingsEntries: Record<string, TDesktopSettingsEntries>;
  settingsPaneIds: string[];
  allowedLinkSchemes: TAllowedLinkScheme[];
  tunnelAllowedIds: string[];
  tunnels: TActiveTunnel[];
};

type TAddServerError = 'invalid-url' | 'unreachable' | 'duplicate';

type TUpdateStatus =
  | 'unsupported'
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'error';

type TUpdateState = {
  currentVersion: string;
  status: TUpdateStatus;
  latestVersion: string | null;
  percent: number;
  manual: boolean;
};

type TPickableSource = {
  id: string;
  name: string;
  kind: 'screen' | 'window' | 'audio';
  thumbnail: string;
};

type TSourcePickRequest = {
  requestId: number;
  sources: TPickableSource[];
  audio?: boolean;
};

type TDesktopApi = {
  getState: () => Promise<TServersState>;
  onStateChange: (listener: (state: TServersState) => void) => () => void;
  addServer: (input: string) => Promise<TAddServerError | null>;
  removeServer: (id: string) => Promise<void>;
  revokeLinkScheme: (serverId: string, protocol: string) => Promise<void>;
  revokeTunnels: (serverId: string) => Promise<void>;
  closeTunnel: (
    serverId: string,
    pluginId: string,
    tunnelId: string
  ) => Promise<void>;
  setOverlay: (open: boolean) => Promise<void>;
  selectServer: (id: string) => Promise<void>;
  retryServer: (id: string) => Promise<void>;
  setAdding: (adding: boolean) => Promise<void>;
  setRailHidden: (hidden: boolean) => Promise<void>;
  setSettingsOpen: (open: boolean) => Promise<void>;
  confirmLeaveServerSettings: () => Promise<boolean>;
  setServerSettingsPane: (pane: TServerSettingsPane | null) => Promise<void>;
  updateSettings: (settings: Partial<TDesktopSettings>) => Promise<void>;
  updateClientPreferences: (patch: TClientPreferencesPatch) => Promise<void>;
  cancelNativeEncoderBenchmark?: (id: string) => Promise<void>;
  getNativeEncoderReport?: (
    request?: TNativeEncoderBenchmarkRequest
  ) => Promise<TNativeEncoderReport>;
  togglePerformanceOverlay: () => Promise<void>;
  toggleMenuBar: () => Promise<void>;
  getUpdateState: () => Promise<TUpdateState>;
  onUpdateStateChange: (listener: (state: TUpdateState) => void) => () => void;
  checkForUpdates: () => Promise<void>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
  getAppFolder: () => Promise<string>;
  openAppFolder: () => Promise<void>;
  getLogsFolder: () => Promise<string>;
  openLogsFolder: () => Promise<void>;
  exportDiagnostics: () => Promise<'saved' | 'cancelled' | 'failed'>;
  onSourcePickRequest: (
    listener: (request: TSourcePickRequest) => void
  ) => () => void;
  answerSourcePick: (
    requestId: number,
    sourceId: string | null
  ) => Promise<void>;
};

type TProcessGroup = 'Main' | 'Renderer' | 'GPU' | 'Utility' | 'Other';

type TProcessUsage = {
  group: TProcessGroup;
  count: number;
  memoryKb: number;
  cpuPercent: number;
};

type TPerformanceOverlayApi = {
  onUpdate: (listener: (usage: TProcessUsage[]) => void) => () => void;
};

export type {
  TActiveTunnel,
  TAddServerError,
  TAllowedLinkScheme,
  TDesktopApi,
  TDesktopSettings,
  TPerformanceOverlayApi,
  TPickableSource,
  TProcessGroup,
  TProcessUsage,
  TServer,
  TServerSettingsPane,
  TServersState,
  TServerStatus,
  TSettingsTab,
  TSourcePickRequest,
  TUpdateState,
  TUpdateStatus
};
