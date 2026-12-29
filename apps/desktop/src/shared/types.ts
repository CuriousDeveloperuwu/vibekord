import type {
  TClientPreferencesPatch,
  TDesktopConnectionState,
  TDesktopMismatch,
  TDesktopSettingsEntries,
  TDesktopSettingsMode,
  TDesktopSharedServiceUser,
  TDesktopTunnel,
  TDesktopUnreadState,
  TSharedServiceOffer,
  TSharedServicePort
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

/** something on this computer that listens on ports */
type TServiceCandidate = {
  name: string;
  process: string;
  // undefined for programs that are not a game we know
  game?: string;
  ports: (TSharedServicePort & { isSuggested: boolean })[];
};

/** set up once and offered again. it stays on this computer */
type TSavedService = TSharedServiceOffer & {
  id: string;
  // finds it again, also with another port
  process?: string;
  isDirectAllowed?: boolean;
};

type TShareRequest = {
  offer: TSharedServiceOffer;
  savedId?: string;
  process?: string;
  isSaved: boolean;
  isDirectAllowed: boolean;
};

type TActiveSharedService = {
  serverId: string;
  serviceId: string;
  name: string;
  isOwn: boolean;
  // of the own service, or where the other one can be reached
  connections: number;
  address?: string;
};

type TShareServiceState = {
  serverName: string;
  users: TDesktopSharedServiceUser[];
  saved: TSavedService[];
  // of what is shared on this server right now
  sharedPorts: TSharedServicePort[];
  language?: string;
  theme?: string;
};

/** of the window in which the person decides what is shared */
type TShareServiceApi = {
  getState: () => Promise<TShareServiceState>;
  detect: () => Promise<TServiceCandidate[]>;
  // resolves with what went wrong, the window closes otherwise
  share: (request: TShareRequest) => Promise<string | null>;
  remove: (savedId: string) => Promise<void>;
  cancel: () => Promise<void>;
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
  sharedServicesAllowedIds: string[];
  sharedServices: TActiveSharedService[];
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
  revokeSharedServices: (serverId: string) => Promise<void>;
  endSharedService: (serverId: string, serviceId: string) => Promise<void>;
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
  TActiveSharedService,
  TActiveTunnel,
  TAddServerError,
  TAllowedLinkScheme,
  TDesktopApi,
  TDesktopSettings,
  TPerformanceOverlayApi,
  TPickableSource,
  TProcessGroup,
  TProcessUsage,
  TSavedService,
  TServer,
  TServerSettingsPane,
  TServersState,
  TServerStatus,
  TServiceCandidate,
  TSettingsTab,
  TShareRequest,
  TShareServiceApi,
  TShareServiceState,
  TSourcePickRequest,
  TUpdateState,
  TUpdateStatus
};
