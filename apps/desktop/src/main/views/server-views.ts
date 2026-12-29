import {
  createDiagnosticEvent,
  DESKTOP_BRIDGE_VERSION,
  DESKTOP_CONNECTION_STATES,
  DESKTOP_MISMATCHES,
  diagnosticPrefix,
  LEGACY_DESKTOP_BRIDGE_VERSION,
  legacyDesktopMediaPreferences,
  MEDIA_DESKTOP_BRIDGE_VERSION,
  nativeCaptureSettings,
  parseBrowserDiagnostic,
  parseClientPreferences,
  PREVIEW_DESKTOP_BRIDGE_VERSION,
  QUICK_DESKTOP_BRIDGE_VERSION,
  QUICK_STREAM_ACTION,
  SETTINGS_DESKTOP_BRIDGE_VERSION,
  SOURCE_LOSS_DESKTOP_BRIDGE_VERSION,
  zPluginId,
  zPluginTunnelId,
  zPluginTunnelInfo,
  zSharedServiceName,
  zSharedServicePorts,
  zSharedServicesDirect,
  type TClientPreferences,
  type TClientPreferencesPatch,
  type TDesktopConnectionState,
  type TDesktopMismatch,
  type TDesktopSettingsEntries,
  type TDesktopSharedServiceAnswer,
  type TDesktopSharedServiceRequest,
  type TDesktopUnreadState,
  type TSharedMediaPreferences
} from '@sharkord/shared';
import {
  app,
  desktopCapturer,
  nativeImage,
  screen,
  session,
  shell,
  WebContentsView,
  type BrowserWindow,
  type DesktopCapturerSource,
  type IpcMainInvokeEvent,
  type WebFrameMain
} from 'electron';
import { randomUUID } from 'node:crypto';
import { release } from 'node:os';
import path from 'path';
import { z } from 'zod';
import { BridgeChannel } from '../../shared/bridge-channels';
import { RAIL_WIDTH } from '../../shared/constants';
import type { TNativeEncoderSelection } from '../../shared/native-encoder';
import type {
  TPickableSource,
  TServer,
  TServerSettingsPane,
  TServerStatus
} from '../../shared/types';
import { comboToAccelerator } from '../hotkeys/combo-to-accelerator';
import {
  clearServerHotkeys,
  getHotkeyCapabilities,
  setServerHotkeys
} from '../hotkeys/global-hotkeys';
import { i18n } from '../i18n';
import { createDiagnosticRateLimit } from '../logs/diagnostic-journal';
import { recordDesktopDiagnostic, recordDiagnostic } from '../logs/diagnostics';
import { createLogger, createObsLogger } from '../logs/logger';
import { attachContextMenu } from '../menu/context-menu';
import { notificationSchema } from '../notifications/notification-schema';
import { showNotification } from '../notifications/show-notification';
import type { TChromiumAudioSelection } from '../screen-share/chromium-audio-processes';
import {
  createLeagueCaptureFollow,
  listNativeLeagueWindows
} from '../screen-share/league-capture-follow';
import {
  findMissingLeagueWindows,
  matchNativeLeagueWindows
} from '../screen-share/league-window';
import {
  actOnNativeSourceLoss,
  canUseNativeCapture,
  getNativeSourceLoss,
  listNativeAudioApplications,
  LOCAL_CAPTURE,
  nativeCaptureDiagnosticsEnabled,
  startNativeCapture,
  stopNativeCapture,
  switchNativeCapture
} from '../screen-share/native-capture';
import { createQuickStream } from '../screen-share/quick-stream';
import {
  sameGameWindow,
  type TGameWindowIdentity
} from '../screen-share/quick-stream-model';
import { readGameWindow } from '../screen-share/quick-stream-platform';
import { createSourcePickerRefresh } from '../screen-share/source-picker-refresh';
import {
  listChromiumAudioProcesses,
  startSystemAudio,
  stopSystemAudio
} from '../screen-share/system-audio';
import {
  getWindowsWindowHandle,
  resolveWindowsAudioDeviceId,
  resolveWindowsWindowIdentity,
  shouldEnableWindowsGameCapture,
  supportsWindowsProcessLoopback
} from '../screen-share/windows-application-audio';
import type { TMediaAccessScope } from '../servers/confirm-media-access';
import {
  createSharedServices,
  type TSharedServicesAccess
} from '../shared-services/shared-services';
import type { TTunnelTicket } from '../tunnels/tunnel-listener';
import {
  createTunnels,
  type TTunnelAccess,
  type TTunnelKey
} from '../tunnels/tunnels';
import { checkForUpdatesIfStale } from '../updater/auto-updater';
import { getClientEntry, installBundledClient } from './bundled-client';
import { classifyLink } from './classify-link';
import {
  isSameOrigin,
  registerServerViewPermissions
} from './server-view-permissions';

type TPageState = 'loading' | 'loaded' | 'error';

type TLayout = {
  railVisible: boolean;
  fullShell: boolean;
};

const unreadStateSchema = z.object({
  count: z.number().int().min(0),
  mentioned: z.boolean()
});

const connectionStateSchema = z.enum(DESKTOP_CONNECTION_STATES);

const mismatchSchema = z.enum(DESKTOP_MISMATCHES);
const clientPreferencesPatchSchema = z.record(
  z.string(),
  z.string().nullable()
);
const settingsEntriesSchema = z
  .object({
    canAdminister: z.boolean(),
    plugins: z
      .array(
        z.object({ id: z.string().min(1).max(200), name: z.string().max(200) })
      )
      .max(100)
  })
  .nullable();

// shown in a native dialog, so the page cannot lay it out with line breaks
const zShownName = z
  .string()
  .max(200)
  .transform((name) =>
    name
      .replace(/[\p{C}\s]+/gu, ' ')
      .trim()
      .slice(0, 100)
  );

const tunnelRequestSchema = zPluginTunnelInfo.omit({ id: true }).extend({
  pluginId: zPluginId,
  tunnelId: zPluginTunnelId,
  name: zShownName,
  pluginName: zShownName
});

const tunnelTicketSchema = z.object({
  ticket: z.string().regex(/^[0-9a-f]{64}$/),
  token: z
    .string()
    .max(4_096)
    .regex(/^[\x21-\x7e]+$/)
});

const TUNNEL_TICKET_TIMEOUT_MS = 10_000;

const sharedServiceUsersSchema = z
  .array(z.object({ id: z.number().int().positive(), name: zShownName }))
  .max(10_000);

const sharedServiceTargetSchema = z.object({
  serviceId: z.uuid(),
  userId: z.number().int().positive(),
  userName: zShownName,
  name: zShownName.pipe(zSharedServiceName),
  game: zSharedServiceName.optional(),
  ports: zSharedServicePorts,
  isDirectWanted: z.boolean().optional(),
  canUseOtherPorts: z.boolean().optional()
});

const sharedServiceJoinSchema = z.object({
  serviceId: z.uuid(),
  connectionId: z.uuid(),
  userId: z.number().int().positive().optional()
});

const sharedServiceAnswerSchema = tunnelTicketSchema.partial().extend({
  id: z.uuid().optional(),
  error: z.string().max(1_000).optional()
});

const SHARED_SERVICE_ANSWER_TIMEOUT_MS = 10_000;

const ERR_ABORTED = -3;
// the dark background of the client, shown until its page paints instead of white
const VIEW_BACKGROUND = '#0a0a0a';
// the name the client opens its voice popout with, see voice-popout.ts
const VOICE_POPOUT_NAME = 'vibekord-voice-popout';
// and those for plugin pages, see plugin-popouts.ts
const PLUGIN_POPOUT_NAME = /^vibekord-plugin-popout-\d+$/;
const LOAD_TIMEOUT_MS = 15_000;
const THUMBNAIL_SIZE = { width: 320, height: 180 };
// the client asks for system audio right after the share starts, outside this window it is refused
// ponytail: a time window, tie it to the capture's lifetime if a page needs it later on
const SYSTEM_AUDIO_WINDOW_MS = 15_000;

const hotkeyBindingsSchema = z
  .array(
    z.object({
      actionId: z.string().min(1).max(200),
      combo: z.string().min(1).max(100)
    })
  )
  .max(100);

const serversLogger = createLogger('servers');
const screenShareLogger = createLogger('screen-share');
const pageLogger = createLogger('page');
const captureDiagnosticsLogger = createObsLogger('screen-receiver');
const receiverDiagnostics = z.object({
  event: z.literal('screen receiver'),
  remoteId: z.number().int(),
  paused: z.boolean(),
  muted: z.boolean(),
  decodedFps: z.number().optional(),
  framesPerSecond: z.number().optional(),
  framesReceived: z.number().optional(),
  framesDecoded: z.number().optional(),
  framesDropped: z.number().optional(),
  packetsLost: z.number().optional(),
  freezeCount: z.number().optional(),
  totalFreezesDuration: z.number().optional(),
  jitter: z.number().optional()
});

const getPartition = (id: string) => `persist:server-${id}`;

type TServerViewsOptions = {
  onChange: () => void;
  onIconChange: (serverId: string) => void;
  onNotificationClick: (serverId: string) => void;
  isMediaAllowed: (serverId: string) => boolean;
  requestMediaAccess: (
    server: TServer,
    scope?: TMediaAccessScope
  ) => Promise<boolean>;
  requestExternalLink: (server: TServer, url: string) => Promise<boolean>;
  pickSource: (
    sources: DesktopCapturerSource[],
    signal?: AbortSignal,
    refresh?: () => Promise<DesktopCapturerSource[]>
  ) => Promise<string | null>;
  pickAudio: (sources: TPickableSource[]) => Promise<string | null>;
  shouldCaptureAllAudioOutputs: () => boolean;
  getDefaultScreenShareEngine?: () => 'obs' | 'chromium' | undefined;
  getNativeEncoderBackend?: () => TNativeEncoderSelection;
  getGlobalMediaPreferences: (
    serverId: string,
    microphoneLabels?: readonly string[]
  ) => TSharedMediaPreferences | null;
  tunnelAccess: TTunnelAccess;
  sharedServicesAccess: TSharedServicesAccess;
  onOpenMediaSettings: () => void;
  onOpenServerSettings: () => void;
  onCloseServerSettings: () => void;
  getClientPreferences: () => TClientPreferences | null;
  onClientPreferencesOffer: (
    serverId: string,
    preferences: TClientPreferences
  ) => void;
  onClientPreferencesUpdate: (
    serverId: string,
    patch: TClientPreferencesPatch
  ) => void;
};

// the shell is a view of its own so it can be drawn over the server views
const createServerViews = (
  win: BrowserWindow,
  shellView: WebContentsView,
  {
    onChange,
    onIconChange,
    onNotificationClick,
    isMediaAllowed,
    requestMediaAccess,
    requestExternalLink,
    pickSource,
    shouldCaptureAllAudioOutputs,
    getDefaultScreenShareEngine = () => undefined,
    getNativeEncoderBackend = () => 'auto',
    getGlobalMediaPreferences,
    tunnelAccess,
    sharedServicesAccess,
    onOpenMediaSettings,
    onOpenServerSettings,
    onCloseServerSettings,
    getClientPreferences,
    onClientPreferencesOffer,
    onClientPreferencesUpdate
  }: TServerViewsOptions
) => {
  const views = new Map<string, WebContentsView>();
  const quickCancels = new Map<string, () => void>();
  const cancelQuickStarts = () => quickCancels.forEach((cancel) => cancel());
  const tunnels = createTunnels(tunnelAccess, (serverId) => {
    const view = views.get(serverId);

    if (view && !view.webContents.isDestroyed()) {
      view.webContents.send(
        BridgeChannel.TUNNELS_CHANGED,
        tunnels.getOfServer(serverId)
      );
    }

    onChange();
  });
  const sharedServices = createSharedServices(
    sharedServicesAccess,
    (serverId) => {
      const view = views.get(serverId);

      if (view && !view.webContents.isDestroyed()) {
        view.webContents.send(
          BridgeChannel.SHARED_SERVICE_CONNECTIONS_CHANGED,
          sharedServices.getConnections(serverId)
        );
        view.webContents.send(
          BridgeChannel.OWN_SHARED_SERVICES_CHANGED,
          sharedServices.getOwn(serverId)
        );
      }

      onChange();
    }
  );
  const closeLocalPorts = (serverId: string) => {
    tunnels.closeServer(serverId);
    sharedServices.closeServer(serverId);
  };
  const unread = new Map<string, TDesktopUnreadState>();
  const pageStates = new Map<string, TPageState>();

  const openLink = async (server: TServer, url: string) => {
    const kind = classifyLink(url);

    let scheme = 'invalid';

    if (URL.canParse(url)) {
      ({ protocol: scheme } = new URL(url));
    }

    const details = { serverId: server.id, scheme };

    if (kind === 'blocked') {
      serversLogger.warn('external link blocked', details);

      return;
    }

    if (kind === 'app') {
      const isConfirmed = await requestExternalLink(server, url);

      if (!isConfirmed) {
        serversLogger.info('external link declined', details);

        return;
      }
    }

    serversLogger.info('opening external link', details);

    await shell.openExternal(url);
  };

  const openExternal = (server: TServer, url: string) => {
    openLink(server, url).catch((error) => {
      serversLogger.error('failed to open an external link', error);
    });
  };
  const connectionStates = new Map<string, TDesktopConnectionState>();
  const connectedClients = new Set<string>();
  const vibekordServers = new Set<string>();
  const mismatches = new Map<string, TDesktopMismatch>();
  const settingsEntries = new Map<string, TDesktopSettingsEntries>();
  // interfaces that can draw their settings into the settings window
  const settingsPaneIds = new Set<string>();
  // servers the bundled interface does not support, until the next start
  const serverClientIds = new Set<string>();
  let bundledClientEnabled = true;
  const usesBundledClient = (id: string) =>
    bundledClientEnabled &&
    !serverClientIds.has(id) &&
    getClientEntry() !== null;
  const waiters = new Set<() => void>();
  const favicons = new Map<string, string>();
  // insertion ordered, the last one joined voice most recently
  const voiceServerIds = new Set<string>();
  const openPopouts = new Map<string, number>();
  let activeId: string | null = null;
  let layoutState: TLayout = { railVisible: false, fullShell: false };
  let settingsPane: (TServerSettingsPane & { server: TServer }) | null = null;
  let showSettingsPane = true;
  let settingsDirty = false;
  let backgroundThrottled = true;
  let spellcheckEnabled = true;

  const layout = () => {
    const { width, height } = win.getContentBounds();
    const inset = layoutState.railVisible ? RAIL_WIDTH : 0;

    for (const view of views.values()) {
      view.setBounds({
        x: inset,
        y: 0,
        width: Math.max(width - inset, 0),
        height
      });
    }

    if (layoutState.fullShell) {
      shellView.setBounds({ x: 0, y: 0, width, height });
      shellView.setVisible(true);
      const pane = settingsPane;
      const view = pane && views.get(pane.id);
      if (pane && view && showSettingsPane) {
        const { bounds } = pane;
        const x = Math.min(width, Math.max(inset, bounds.x));
        const y = Math.min(height, bounds.y);
        const paneWidth = Math.min(width - x, bounds.width);
        const paneHeight = Math.min(height - y, bounds.height);
        view.setBounds({ x, y, width: paneWidth, height: paneHeight });
        view.setVisible(
          pageStates.get(pane.id) === 'loaded' &&
            paneWidth > 0 &&
            paneHeight > 0
        );
        win.contentView.addChildView(view);
      }
    } else {
      shellView.setBounds({ x: 0, y: 0, width: inset, height });
      shellView.setVisible(inset > 0);
    }
  };

  // a call keeps its server at full speed even when hidden or covered, a throttled renderer
  // delays the audio and screen share it is sending
  const applyBackgroundThrottling = (id: string) => {
    const view = views.get(id);

    if (!view) {
      return;
    }

    view.webContents.setBackgroundThrottling(
      backgroundThrottled && !voiceServerIds.has(id) && !openPopouts.get(id)
    );
  };

  const createView = (server: TServer) => {
    const leagueFollow = createLeagueCaptureFollow(win);
    let audioGeneration = 0;
    let quickAudioGeneration = 0;
    let manualSwitchUntil = 0;
    let pendingAudio:
      | {
          at: number;
          selection: TChromiumAudioSelection;
          quickWindow?: TGameWindowIdentity;
        }
      | undefined;
    const clearSystemAudio = () => {
      audioGeneration += 1;
      manualSwitchUntil = 0;
      pendingAudio = undefined;
      stopSystemAudio(server.id);
    };
    // one partition per server keeps logins and storage isolated from each other
    const serverSession = session.fromPartition(getPartition(server.id));

    serverSession.setSpellCheckerEnabled(spellcheckEnabled);

    installBundledClient(serverSession, server.url, () =>
      usesBundledClient(server.id)
    );

    registerServerViewPermissions({
      serverSession,
      server,
      serversLogger,
      requestMediaAccess,
      isMediaAllowed,
      openExternal
    });

    // no useSystemPicker: on macos 15+ it replaces this handler, and the loopback audio with it
    serverSession.setDisplayMediaRequestHandler(async (request, callback) => {
      // Every capture request, not just Quick Stream, belongs to the active
      // server's current top-level document. Recheck after asynchronous pickers.
      const frameAllowed = () =>
        !view.webContents.isDestroyed() &&
        !!request.frame &&
        request.frame === view.webContents.mainFrame &&
        activeId === server.id &&
        isSameOrigin(server.url, request.frame.url);
      if (!frameAllowed()) {
        callback({});
        return;
      }

      const generation = ++audioGeneration;
      pendingAudio = undefined;
      const quickDisplay = quickStream.beginDisplay();
      const quickValid = () =>
        frameAllowed() && (!quickDisplay || quickDisplay());
      if (!quickValid()) {
        callback({});
        return;
      }
      const manualSwitch = manualSwitchUntil > Date.now();
      manualSwitchUntil = 0;
      const followRequest = manualSwitch ? undefined : leagueFollow.begin();
      const followValid = () =>
        !followRequest || leagueFollow.isCurrent(followRequest.generation);
      let source: DesktopCapturerSource | undefined;

      try {
        const sources = await desktopCapturer.getSources({
          types: ['screen', 'window'],
          thumbnailSize: THUMBNAIL_SIZE
        });

        // An environment variable or source count cannot prove portal consent.
        // Confirm even a single offered source instead of auto-sharing a desktop.
        if (sources.length > 0) {
          const sourceId = await pickSource(sources);

          source = sources.find(({ id }) => id === sourceId);
        }
      } catch (error) {
        screenShareLogger.error('listing the sources failed', error);
        recordDesktopDiagnostic('warn', 'capture picker failed', {
          view: captureOwner,
          errorName: error instanceof Error ? error.name : undefined
        });
      }

      if (!source || generation !== audioGeneration || !quickValid()) {
        screenShareLogger.info('no source was picked', { serverId: server.id });
        recordDesktopDiagnostic('info', 'capture dismissed', {
          view: captureOwner
        });
        callback({});

        return;
      }

      if (
        !view.webContents.isDestroyed() &&
        !!request.frame &&
        request.frame === view.webContents.mainFrame &&
        isSameOrigin(server.url, request.frame.url) &&
        activeId === server.id &&
        voiceServerIds.has(server.id) &&
        connectedClients.has(server.id) &&
        connectionStates.get(server.id) === 'connected'
      ) {
        if (followRequest) await leagueFollow.confirm(source, followRequest);
      }
      if (
        !followValid() ||
        view.webContents.isDestroyed() ||
        generation !== audioGeneration ||
        !quickValid()
      ) {
        callback({});
        return;
      }

      const canPickAudio = () =>
        quickValid() &&
        generation === audioGeneration &&
        !view.webContents.isDestroyed() &&
        !!request.frame &&
        request.frame === view.webContents.mainFrame &&
        activeId === server.id &&
        voiceServerIds.has(server.id) &&
        connectedClients.has(server.id) &&
        connectionStates.get(server.id) === 'connected' &&
        isSameOrigin(server.url, request.frame.url);

      if (process.platform === 'linux' && request.audioRequested) {
        if (!canPickAudio() || !followValid()) {
          callback({});
          return;
        }

        // x11 window PID properties are client-controlled. Only route audio
        // automatically when the picker confirms an identifiable X11 monitor.
        const x11 =
          process.env.XDG_SESSION_TYPE === 'x11' &&
          !process.env.WAYLAND_DISPLAY;
        const displayId = source.display_id;
        const displays = screen.getAllDisplays();
        if (
          x11 &&
          source.id.startsWith('screen:') &&
          displays.some(({ id }) => String(id) === displayId)
        ) {
          pendingAudio = { at: Date.now(), selection: 'system' };
        }
      }

      if (process.platform === 'win32' && request.audioRequested) {
        if (!canPickAudio()) {
          callback({});
          return;
        }

        const audio = await resolveWindowsAudioDeviceId(source.id, () => [
          process.pid,
          ...app.getAppMetrics().map(({ pid }) => pid)
        ]);
        if (!canPickAudio() || !followValid()) {
          callback({});
          return;
        }

        screenShareLogger.info('Windows capture started', {
          serverId: server.id,
          audio: audio
            ? source.id.startsWith('screen:')
              ? 'system-excluding-own'
              : 'application'
            : 'none'
        });

        let audioMode = 'off';
        if (audio) {
          audioMode = source.id.startsWith('screen:')
            ? 'system'
            : 'application';
        }
        recordDesktopDiagnostic('info', 'capture selected', {
          view: captureOwner,
          sourceKind: source.id.startsWith('screen:') ? 'screen' : 'window',
          requestedAudio: request.audioRequested,
          audioAvailable: !!audio,
          audioMode
        });

        // Electron 44.10.2 forwards an arbitrary audio device ID to Chromium
        // (electron_browser_context.cc). Its public types only expose loopback
        // literals, so keep the undocumented escape hatch isolated here.
        if (audio) {
          callback({ video: source, audio: audio as 'loopback' });
        } else {
          callback({ video: source });
        }
        return;
      }

      // macOS 14.2+ uses system loopback; Linux uses the virtual microphone.
      const canLoopback =
        process.platform === 'darwin' && source.id.startsWith('screen:');

      const isLoopback = request.audioRequested && canLoopback;

      screenShareLogger.info('capture started', {
        serverId: server.id,
        kind: source.id.startsWith('screen:') ? 'screen' : 'window',
        audioRequested: request.audioRequested,
        audio: isLoopback ? 'loopback' : 'none'
      });

      let audioMode = 'off';
      if (isLoopback) audioMode = 'loopback';
      else if (pendingAudio) audioMode = 'venmic';
      recordDesktopDiagnostic('info', 'capture selected', {
        view: captureOwner,
        sourceKind: source.id.startsWith('screen:') ? 'screen' : 'window',
        requestedAudio: request.audioRequested,
        audioMode
      });

      // electron rejects an audio key that is present but undefined
      if (isLoopback) {
        callback({ video: source, audio: 'loopback' });

        return;
      }

      callback({ video: source });
    });

    const view = new WebContentsView({
      webPreferences: {
        session: serverSession,
        preload: path.join(__dirname, '../preload/server-view.js'),
        additionalArguments: nativeCaptureDiagnosticsEnabled
          ? ['--vibekord-capture-debug']
          : [],
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: backgroundThrottled,
        v8CacheOptions: 'bypassHeatCheck'
      }
    });

    attachContextMenu(view.webContents);

    const captureOwner = view.webContents.id;
    const quickAllowed = () =>
      !view.webContents.isDestroyed() &&
      isSameOrigin(server.url, view.webContents.getURL()) &&
      activeId === server.id &&
      [...voiceServerIds].at(-1) === server.id &&
      connectedClients.has(server.id) &&
      connectionStates.get(server.id) === 'connected';
    const quickStream = createQuickStream(
      win,
      new URL(server.url).origin,
      quickAllowed,
      () => requestMediaAccess(server),
      async (source) => {
        if (!quickAllowed() || !leagueFollow.prepare()) return false;
        await leagueFollow.confirm(source, leagueFollow.begin());
        return quickAllowed();
      },
      () =>
        process.platform === 'linux' &&
        getGlobalMediaPreferences(server.id)?.devices.shareSystemAudio === true,
      (identity) => {
        quickAudioGeneration++;
        pendingAudio = undefined;
        if (
          !quickAllowed() ||
          process.platform !== 'linux' ||
          getGlobalMediaPreferences(server.id)?.devices.shareSystemAudio !==
            true
        )
          return;
        // Only a unique PipeWire application owned by the verified X11 PID.
        // Never guess a child process or widen to system audio.
        const matches = listChromiumAudioProcesses().filter(
          ({ pid }) => pid === String(identity.pid)
        );
        if (matches.length === 1)
          pendingAudio = {
            at: Date.now(),
            selection: matches[0]!,
            quickWindow: identity
          };
      },
      () => {
        quickAudioGeneration++;
        if (pendingAudio?.quickWindow) pendingAudio = undefined;
      }
    );
    quickCancels.set(server.id, quickStream.cancel);
    view.webContents.once('destroyed', () => {
      if (quickCancels.get(server.id) === quickStream.cancel)
        quickCancels.delete(server.id);
    });
    const stopCapture = () => {
      quickStream.cancel();
      clearSystemAudio();
      void stopNativeCapture(captureOwner);
    };
    view.webContents.ipc.handle(
      BridgeChannel.GET_SCREEN_SHARE_ENGINE,
      (event) => {
        const frame = event.senderFrame;
        if (
          !frame ||
          frame !== view.webContents.mainFrame ||
          !isSameOrigin(server.url, frame.url)
        )
          return;
        return getDefaultScreenShareEngine();
      }
    );
    view.webContents.ipc.handle(
      BridgeChannel.GET_GLOBAL_MEDIA,
      async (event, version: unknown = LEGACY_DESKTOP_BRIDGE_VERSION) => {
        if (
          version !== LEGACY_DESKTOP_BRIDGE_VERSION &&
          version !== MEDIA_DESKTOP_BRIDGE_VERSION &&
          version !== PREVIEW_DESKTOP_BRIDGE_VERSION &&
          version !== QUICK_DESKTOP_BRIDGE_VERSION &&
          version !== SETTINGS_DESKTOP_BRIDGE_VERSION &&
          version !== SOURCE_LOSS_DESKTOP_BRIDGE_VERSION &&
          version !== DESKTOP_BRIDGE_VERSION
        )
          return null;
        if (
          !event.senderFrame ||
          event.senderFrame !== view.webContents.mainFrame ||
          !isSameOrigin(server.url, event.senderFrame.url)
        )
          return null;
        const initial = getGlobalMediaPreferences(server.id);
        const serialize = (preferences: TSharedMediaPreferences | null) => {
          if (preferences && version === LEGACY_DESKTOP_BRIDGE_VERSION) {
            return legacyDesktopMediaPreferences(preferences);
          }
          return preferences;
        };
        if (!initial?.preferredDevices.microphone || !isMediaAllowed(server.id))
          return serialize(initial);

        let labels: string[] = [];
        try {
          // use the approved origin's device list without exposing salted identifiers
          const result: unknown =
            await view.webContents.executeJavaScriptInIsolatedWorld(1001, [
              {
                code: `navigator.mediaDevices.enumerateDevices().then(devices =>
            devices.filter(device => device.kind === 'audioinput' && device.label &&
              device.deviceId && device.deviceId !== 'default' && device.deviceId !== 'communications')
              .map(device => device.label)
          )`
              }
            ]);
          if (
            Array.isArray(result) &&
            result.every((label) => typeof label === 'string')
          )
            labels = result;
        } catch {
          // an unavailable device list uses the global EQ
        }

        if (
          view.webContents.isDestroyed() ||
          event.senderFrame !== view.webContents.mainFrame ||
          !isSameOrigin(server.url, event.senderFrame.url)
        )
          return null;
        return serialize(getGlobalMediaPreferences(server.id, labels));
      }
    );
    view.webContents.ipc.handle(BridgeChannel.OPEN_MEDIA_SETTINGS, (event) => {
      if (
        event.senderFrame &&
        event.senderFrame === view.webContents.mainFrame &&
        (activeId === server.id ||
          (showSettingsPane && settingsPane?.id === server.id)) &&
        isSameOrigin(server.url, event.senderFrame.url)
      )
        onOpenMediaSettings();
    });
    view.webContents.ipc.handle(
      BridgeChannel.NATIVE_CAPTURE_AVAILABLE,
      (event) =>
        !!event.senderFrame &&
        event.senderFrame === view.webContents.mainFrame &&
        activeId === server.id &&
        voiceServerIds.has(server.id) &&
        connectedClients.has(server.id) &&
        connectionStates.get(server.id) === 'connected' &&
        isSameOrigin(server.url, event.senderFrame.url) &&
        canUseNativeCapture(server.url)
    );
    const isCurrentServerFrame = (frame: WebFrameMain | null) =>
      !view.webContents.isDestroyed() &&
      !!frame &&
      !frame.detached &&
      frame === view.webContents.mainFrame &&
      isSameOrigin(server.url, frame.url);
    view.webContents.ipc.handle(
      BridgeChannel.GET_SERVER_SETTINGS_MODE,
      (event) => {
        if (!isCurrentServerFrame(event.senderFrame)) return null;

        if (!settingsPaneIds.has(server.id)) {
          settingsPaneIds.add(server.id);
          changed();
        }

        return settingsPane?.id === server.id ? settingsPane.mode : null;
      }
    );
    view.webContents.ipc.handle(
      BridgeChannel.SERVER_SETTINGS_SECTION_CHANGED,
      (event) =>
        isCurrentServerFrame(event.senderFrame) &&
        settingsPane?.id === server.id
          ? settingsPane.section
          : null
    );
    view.webContents.ipc.handle(BridgeChannel.OPEN_SERVER_SETTINGS, (event) => {
      if (activeId === server.id && isCurrentServerFrame(event.senderFrame))
        onOpenServerSettings();
    });
    view.webContents.ipc.handle(
      BridgeChannel.CLOSE_SERVER_SETTINGS,
      (event) => {
        if (
          showSettingsPane &&
          settingsPane?.id === server.id &&
          isCurrentServerFrame(event.senderFrame)
        ) {
          settingsDirty = false;
          onCloseServerSettings();
        }
      }
    );
    view.webContents.ipc.on(
      BridgeChannel.SET_SERVER_SETTINGS_DIRTY,
      (event, dirty: unknown) => {
        if (
          settingsPane?.id === server.id &&
          typeof dirty === 'boolean' &&
          isCurrentServerFrame(event.senderFrame)
        )
          settingsDirty = dirty;
      }
    );
    const ownsObsSession = (frame: WebFrameMain | null) =>
      isCurrentServerFrame(frame) &&
      voiceServerIds.has(server.id) &&
      connectedClients.has(server.id) &&
      connectionStates.get(server.id) === 'connected';
    const canStartObs = (frame: WebFrameMain | null) =>
      activeId === server.id && ownsObsSession(frame);
    const pickWindowsObsSource =
      (canStart: () => boolean, audioRequested: boolean, manual = false) =>
      async (signal: AbortSignal) => {
        if (!manual) leagueFollow.prepare();
        const followRequest = manual ? undefined : leagueFollow.begin();
        const refreshSources = createSourcePickerRefresh(
          (withThumbnails) =>
            desktopCapturer.getSources({
              types: ['screen', 'window'],
              thumbnailSize: withThumbnails
                ? THUMBNAIL_SIZE
                : { width: 0, height: 0 },
              fetchWindowIcons: false
            }),
          listNativeLeagueWindows
        );
        const enumerate = async () => {
          const { sources, native: nativeLeague } = await refreshSources();
          const missing = findMissingLeagueWindows(sources, nativeLeague);
          const offered = [
            ...sources,
            ...missing.map(({ sourceId, role }): DesktopCapturerSource => {
              const image = nativeImage.createEmpty();
              return {
                id: sourceId,
                name: i18n.t(`nativeWindows.league.${role}`),
                thumbnail: image,
                display_id: '',
                appIcon: image
              };
            })
          ];
          return { offered, missing };
        };
        let latest = await enumerate();
        if (signal.aborted || !canStart()) return;
        const refresh = async () => {
          if (signal.aborted || !canStart()) return [];
          const next = await enumerate();
          if (signal.aborted || !canStart()) return [];
          latest = next;
          return next.offered;
        };
        const selectedId = await pickSource(latest.offered, signal, refresh);
        if (signal.aborted || !canStart() || !selectedId) return;
        // The selected ID and native League identity must come from the same
        // latest offered list. Identity is still rechecked after consent.
        const { offered, missing } = latest;
        const source = offered.find(({ id }) => id === selectedId);
        if (!source) return;
        const handle = getWindowsWindowHandle(source.id);
        const identity = handle
          ? await resolveWindowsWindowIdentity(source.id)
          : undefined;
        if (signal.aborted || !canStart()) return;
        const metrics = app.getAppMetrics();
        const ownPids = [process.pid, ...metrics.map(({ pid }) => pid)];
        const nativeSelection = missing.find(
          ({ sourceId }) => sourceId === selectedId
        );
        // A cached native-only item is only a display hint. Revalidate its
        // actual executable before granting capture or process-audio access.
        if (nativeSelection) {
          const actual =
            identity?.executable && handle
              ? matchNativeLeagueWindows([
                  { id: handle, executable: identity.executable }
                ])[0]
              : undefined;
          if (
            !actual ||
            actual.role !== nativeSelection.role ||
            actual.root !== nativeSelection.root
          )
            throw new Error(i18n.t('nativeWindows.windowChanged'));
        }
        const canUseApp = Boolean(
          identity &&
          !ownPids.includes(identity.pid) &&
          supportsWindowsProcessLoopback(release())
        );
        let windowsAudio: 'off' | 'application' | 'system' = 'off';
        if (audioRequested) {
          if (handle && canUseApp) windowsAudio = 'application';
          else if (!handle && source.id.startsWith('screen:'))
            windowsAudio = 'system';
        }
        if (handle) {
          const initial = identity
            ? `window:${handle}:${identity.pid}:${identity.started}`
            : `window:${handle}`;
          if (followRequest)
            await leagueFollow.confirm(source, followRequest, signal);
          if (signal.aborted || !canStart()) return;
          // Recheck identity after potentially long confirmation dialogs.
          if (identity) {
            const confirmed = await resolveWindowsWindowIdentity(source.id);
            if (
              !confirmed ||
              confirmed.pid !== identity.pid ||
              confirmed.started !== identity.started ||
              signal.aborted ||
              !canStart()
            )
              throw new Error(i18n.t('nativeWindows.windowChanged'));
          }
          const league = followRequest
            ? leagueFollow.getApprovedWindow(followRequest.generation)
            : undefined;
          if (
            !manual &&
            nativeSelection &&
            (league?.root !== nativeSelection.root ||
              league.role !== nativeSelection.role)
          )
            throw new Error(i18n.t('nativeWindows.windowChanged'));
          return {
            source: initial,
            windowsAudio,
            leagueRoot: league?.root,
            gameCapture: shouldEnableWindowsGameCapture(
              identity,
              ownPids,
              league?.role ?? nativeSelection?.role
            )
          };
        }
        if (!source.id.startsWith('screen:')) return;
        const displays = screen.getAllDisplays();
        const display = displays.find(
          ({ id }) => String(id) === source.display_id
        );
        if (!display)
          throw new Error('Selected display is no longer available');
        const { x, y, width, height } = display.bounds;
        const point = screen.dipToScreenPoint({
          x: x + Math.floor(width / 2),
          y: y + Math.floor(height / 2)
        });
        return {
          source: `screen:${point.x}:${point.y}`,
          windowsAudio
        };
      };

    view.webContents.ipc.handle(
      BridgeChannel.START_LOCAL_SCREEN_CAPTURE,
      async ({ senderFrame }) => {
        if (
          !canStartObs(senderFrame) ||
          !senderFrame ||
          vibekordServers.has(server.id) ||
          getDefaultScreenShareEngine() !== 'obs' ||
          !canUseNativeCapture(server.url)
        )
          return null;

        const defaults = getGlobalMediaPreferences(server.id);
        const devices = defaults?.devices;
        if (!devices) return null;
        const config = nativeCaptureSettings({
          ...devices,
          screenCodec:
            devices.screenCodec === 'video/AV1' ? 'video/AV1' : 'video/H264',
          screenBitrate: Math.max(500, devices.screenBitrate)
        });
        if (!config) throw new Error('Unsupported local OBS capture settings');
        const canStart = () => canStartObs(senderFrame);
        const captureId = await startNativeCapture(
          captureOwner,
          server.url,
          LOCAL_CAPTURE,
          config.profile,
          config.codec,
          config.bitrate,
          'off',
          undefined,
          getNativeEncoderBackend(),
          (packet) => {
            if (ownsObsSession(senderFrame))
              senderFrame.send(BridgeChannel.LOCAL_SCREEN_PACKET, packet);
          },
          process.platform === 'win32'
            ? pickWindowsObsSource(canStart, false)
            : undefined,
          (endedId) => {
            if (isCurrentServerFrame(senderFrame))
              senderFrame.send(BridgeChannel.LOCAL_SCREEN_ENDED, endedId);
          }
        );
        if (!canStart()) {
          await stopNativeCapture(captureOwner, captureId);
          throw new Error('Voice session changed');
        }
        return captureId;
      }
    );

    view.webContents.ipc.handle(
      BridgeChannel.PREPARE_SOURCE_SWITCH,
      (event) => {
        if (!canStartObs(event.senderFrame)) return false;
        manualSwitchUntil = Date.now() + 5000;
        return true;
      }
    );
    view.webContents.ipc.handle(
      BridgeChannel.GET_NATIVE_SOURCE_LOSS,
      (event) =>
        ownsObsSession(event.senderFrame)
          ? getNativeSourceLoss(captureOwner)
          : null
    );
    view.webContents.ipc.handle(
      BridgeChannel.ACT_ON_NATIVE_SOURCE_LOSS,
      (event, id: unknown, action: unknown) => {
        if (
          !canStartObs(event.senderFrame) ||
          typeof id !== 'string' ||
          (action !== 'wait' && action !== 'stop')
        )
          return false;
        return actOnNativeSourceLoss(captureOwner, id, action);
      }
    );
    view.webContents.ipc.handle(
      BridgeChannel.SWITCH_NATIVE_CAPTURE,
      async (event) => {
        const frame = event.senderFrame;
        const canSwitch = () => canStartObs(frame);
        if (!['win32', 'linux'].includes(process.platform) || !canSwitch())
          return false;
        const switched = await switchNativeCapture(
          captureOwner,
          canSwitch,
          (audio, signal) =>
            pickWindowsObsSource(canSwitch, audio, true)(signal)
        );
        if (switched) leagueFollow.cancel();
        return switched;
      }
    );

    view.webContents.ipc.handle(
      BridgeChannel.START_NATIVE_CAPTURE,
      async (
        event,
        token: unknown,
        profile?: unknown,
        codec?: unknown,
        bitrate?: unknown,
        audio?: unknown,
        quickTicket?: unknown
      ) => {
        const frame = event.senderFrame;
        const canStart = () => canStartObs(frame);
        if (!canStart() || !canUseNativeCapture(server.url)) {
          throw new Error(
            'Native OBS capture is only available in the active supported voice session'
          );
        }
        const attempt =
          quickTicket === undefined
            ? undefined
            : quickStream.claimNative(quickTicket);
        const quickWindow = attempt?.identity;
        const requestedAudio =
          quickTicket !== undefined &&
          getGlobalMediaPreferences(server.id)?.devices.shareSystemAudio ===
            false
            ? 'off'
            : audio;
        if (quickTicket !== undefined && !attempt)
          throw new Error('Quick Stream authorization expired');
        try {
          let pickTarget: Parameters<typeof startNativeCapture>[10];
          if (quickWindow) {
            pickTarget = async (signal: AbortSignal) => {
              if (
                !attempt ||
                signal.aborted ||
                !canStart() ||
                !(await attempt.verifyWindow()) ||
                signal.aborted ||
                !canStart()
              )
                return;
              const handle = getWindowsWindowHandle(quickWindow.sourceId);
              if (!handle) return;
              const metrics = app.getAppMetrics();
              const ownPids = [process.pid, ...metrics.map(({ pid }) => pid)];
              if (ownPids.includes(quickWindow.pid)) return;
              const league = matchNativeLeagueWindows([
                { id: handle, executable: quickWindow.executable }
              ])[0];
              const shareAudio =
                requestedAudio === 'auto' &&
                supportsWindowsProcessLoopback(release()) &&
                getGlobalMediaPreferences(server.id)?.devices
                  .shareSystemAudio === true;
              return {
                source: `window:${handle}:${quickWindow.pid}:${quickWindow.started}`,
                windowsAudio: shareAudio ? 'application' : 'off',
                leagueRoot: league?.root,
                // Use the verified HWND (WGC), not title matching, for Quick Stream.
                gameCapture: false
              };
            };
          } else if (process.platform === 'win32') {
            pickTarget = pickWindowsObsSource(
              canStart,
              requestedAudio === 'auto' || requestedAudio === 'system'
            );
          }
          const frame = event.senderFrame;
          const sendToVoice = (channel: BridgeChannel, payload: unknown) => {
            if (
              !frame ||
              frame.detached ||
              view.webContents.isDestroyed() ||
              frame !== view.webContents.mainFrame ||
              activeId !== server.id ||
              !voiceServerIds.has(server.id) ||
              connectionStates.get(server.id) !== 'connected' ||
              !isSameOrigin(server.url, frame.url)
            )
              return;
            frame.send(channel, payload);
          };
          const captureId = await startNativeCapture(
            captureOwner,
            server.url,
            token,
            profile,
            codec,
            bitrate,
            requestedAudio,
            attempt?.signal,
            getNativeEncoderBackend(),
            (packet) =>
              sendToVoice(BridgeChannel.NATIVE_PREVIEW_PACKET, packet),
            pickTarget,
            undefined,
            (stats) => sendToVoice(BridgeChannel.NATIVE_CAPTURE_STATS, stats)
          );
          // Legacy bridge callers still receive void. Quick callers get an opaque local ID.
          if (attempt) {
            if (attempt.signal.aborted || !quickAllowed()) {
              await stopNativeCapture(captureOwner, captureId);
              throw new Error('Quick Stream voice session changed');
            }
            return captureId;
          }
        } finally {
          attempt?.finish();
        }
      }
    );
    view.webContents.ipc.handle(BridgeChannel.LIST_NATIVE_AUDIO, (event) => {
      if (
        process.platform !== 'linux' ||
        event.senderFrame !== view.webContents.mainFrame ||
        activeId !== server.id ||
        !voiceServerIds.has(server.id) ||
        !connectedClients.has(server.id) ||
        connectionStates.get(server.id) !== 'connected' ||
        !canUseNativeCapture(server.url) ||
        !event.senderFrame ||
        !isSameOrigin(server.url, event.senderFrame.url)
      )
        return [];
      return listNativeAudioApplications();
    });
    view.webContents.ipc.handle(
      BridgeChannel.STOP_NATIVE_CAPTURE,
      async (event, captureId?: unknown) => {
        if (
          event.senderFrame !== view.webContents.mainFrame ||
          !event.senderFrame ||
          !isSameOrigin(server.url, event.senderFrame.url)
        )
          return false;
        if (captureId !== undefined) {
          if (typeof captureId !== 'string') return false;
          return stopNativeCapture(captureOwner, captureId);
        }
        await stopNativeCapture(captureOwner);
      }
    );
    view.webContents.on('destroyed', stopCapture);
    view.webContents.on('render-process-gone', stopCapture);

    view.webContents.ipc.on(
      BridgeChannel.GET_BUNDLED_CLIENT,
      (event, href: unknown) => {
        const isServerPage =
          typeof href === 'string' &&
          isSameOrigin(server.url, href) &&
          new URL(href).pathname === '/';

        const entry =
          isServerPage && usesBundledClient(server.id)
            ? getClientEntry()
            : null;

        event.returnValue = entry && {
          entry,
          preferences: getClientPreferences()
        };
      }
    );

    const sharedServiceRequests = new Map<
      string,
      (answer: TDesktopSharedServiceAnswer) => void
    >();
    // only the page is signed in, so it asks its server
    const askSharedServices = (request: TDesktopSharedServiceRequest) =>
      new Promise<TDesktopSharedServiceAnswer>((resolve) => {
        if (view.webContents.isDestroyed()) {
          resolve({});

          return;
        }

        const requestId = randomUUID();
        const finish = (answer: TDesktopSharedServiceAnswer) => {
          clearTimeout(timeout);
          sharedServiceRequests.delete(requestId);
          resolve(answer);
        };
        const timeout = setTimeout(
          () => finish({}),
          SHARED_SERVICE_ANSWER_TIMEOUT_MS
        );

        sharedServiceRequests.set(requestId, finish);
        view.webContents.send(
          BridgeChannel.SHARED_SERVICE_REQUEST,
          requestId,
          request
        );
      });
    const assertSignedInPage = (event: IpcMainInvokeEvent) => {
      if (
        !isCurrentServerFrame(event.senderFrame) ||
        connectionStates.get(server.id) !== 'connected'
      )
        throw new Error('Invalid shared service request');
    };

    view.webContents.ipc.on(
      BridgeChannel.SHARED_SERVICE_REQUEST,
      (event, requestId: unknown, answer: unknown) => {
        if (!isCurrentServerFrame(event.senderFrame)) return;
        if (typeof requestId !== 'string') return;

        const { data = {} } = sharedServiceAnswerSchema.safeParse(answer);

        sharedServiceRequests.get(requestId)?.(data);
      }
    );
    view.webContents.ipc.on(
      BridgeChannel.SYNC_SHARED_SERVICES,
      (event, serviceIds: unknown, options: unknown) => {
        const { data } = z.array(z.string()).safeParse(serviceIds);
        const { data: direct } = zSharedServicesDirect.safeParse(options);

        if (data && isCurrentServerFrame(event.senderFrame)) {
          sharedServices
            .sync(server, data, direct, askSharedServices)
            .catch(() => {});
        }
      }
    );
    view.webContents.ipc.on(
      BridgeChannel.JOIN_SHARED_SERVICE,
      (event, join: unknown) => {
        const { data } = sharedServiceJoinSchema.safeParse(join);

        if (!data || !isCurrentServerFrame(event.senderFrame)) return;

        // whoever wanted to connect sees that it did not work
        sharedServices.join(server, data).catch(() => {});
      }
    );
    view.webContents.ipc.handle(
      BridgeChannel.OPEN_SHARE_SERVICE,
      (event, users: unknown) => {
        assertSignedInPage(event);

        // a server in the background must not open a window over another one
        if (!view.getVisible()) return;

        sharedServices.openShare(
          server,
          sharedServiceUsersSchema.parse(users),
          askSharedServices
        );
      }
    );
    view.webContents.ipc.handle(
      BridgeChannel.CONNECT_SHARED_SERVICE,
      (event, target: unknown) => {
        assertSignedInPage(event);

        return sharedServices.connect(
          server,
          sharedServiceTargetSchema.parse(target),
          askSharedServices
        );
      }
    );
    view.webContents.ipc.handle(
      BridgeChannel.SET_DIRECT_CONNECTION,
      (event, serviceId: unknown, isOn: unknown) => {
        assertSignedInPage(event);

        return sharedServices.setDirect(
          server,
          z.uuid().parse(serviceId),
          z.boolean().parse(isOn)
        );
      }
    );
    view.webContents.ipc.handle(
      BridgeChannel.DISCONNECT_SHARED_SERVICE,
      (event, serviceId: unknown) => {
        if (
          isCurrentServerFrame(event.senderFrame) &&
          typeof serviceId === 'string'
        )
          sharedServices.disconnect(server.id, serviceId);
      }
    );
    view.webContents.ipc.handle(
      BridgeChannel.STOP_SHARED_SERVICE,
      async (event, serviceId: unknown) => {
        if (
          isCurrentServerFrame(event.senderFrame) &&
          typeof serviceId === 'string'
        )
          await sharedServices.stop(server.id, serviceId);
      }
    );

    const ticketRequests = new Map<
      string,
      (ticket: TTunnelTicket | null) => void
    >();
    // only the page is signed in, so it asks its server for the ticket
    const requestTunnelTicket = (pluginId: string, tunnelId: string) =>
      new Promise<TTunnelTicket | null>((resolve) => {
        if (view.webContents.isDestroyed()) {
          resolve(null);

          return;
        }

        const requestId = randomUUID();
        const finish = (ticket: TTunnelTicket | null) => {
          clearTimeout(timeout);
          ticketRequests.delete(requestId);
          resolve(ticket);
        };
        const timeout = setTimeout(
          () => finish(null),
          TUNNEL_TICKET_TIMEOUT_MS
        );

        ticketRequests.set(requestId, finish);
        view.webContents.send(
          BridgeChannel.TUNNEL_TICKET,
          requestId,
          pluginId,
          tunnelId
        );
      });

    view.webContents.ipc.on(
      BridgeChannel.TUNNEL_TICKET,
      (event, requestId: unknown, ticket: unknown) => {
        if (!isCurrentServerFrame(event.senderFrame)) return;
        if (typeof requestId !== 'string') return;

        const { data = null } = tunnelTicketSchema.safeParse(ticket);

        ticketRequests.get(requestId)?.(data);
      }
    );
    view.webContents.ipc.handle(
      BridgeChannel.OPEN_TUNNEL,
      (event, request: unknown) => {
        const { data } = tunnelRequestSchema.safeParse(request);

        if (
          !data ||
          !isCurrentServerFrame(event.senderFrame) ||
          connectionStates.get(server.id) !== 'connected'
        )
          throw new Error('Invalid tunnel request');

        return tunnels.open(server, data, () =>
          requestTunnelTicket(data.pluginId, data.tunnelId)
        );
      }
    );
    view.webContents.ipc.handle(
      BridgeChannel.CLOSE_TUNNEL,
      (event, pluginId: unknown, tunnelId: unknown) => {
        if (
          isCurrentServerFrame(event.senderFrame) &&
          typeof pluginId === 'string' &&
          typeof tunnelId === 'string'
        )
          tunnels.close({ serverId: server.id, pluginId, tunnelId });
      }
    );

    // The interface of a server must not change settings of the app
    const isBundledFrame = (frame: WebFrameMain | null) =>
      usesBundledClient(server.id) && isCurrentServerFrame(frame);

    view.webContents.ipc.on(
      BridgeChannel.OFFER_CLIENT_PREFERENCES,
      (event, preferences: unknown) => {
        if (isBundledFrame(event.senderFrame))
          onClientPreferencesOffer(
            server.id,
            parseClientPreferences(preferences)
          );
      }
    );

    view.webContents.ipc.on(
      BridgeChannel.UPDATE_CLIENT_PREFERENCES,
      (event, patch: unknown) => {
        const parsed = clientPreferencesPatchSchema.safeParse(patch);

        if (parsed.success && isBundledFrame(event.senderFrame))
          onClientPreferencesUpdate(server.id, parsed.data);
      }
    );

    view.webContents.ipc.on(
      BridgeChannel.SET_SERVER_SETTINGS_ENTRIES,
      (event, entries: unknown) => {
        const parsed = settingsEntriesSchema.safeParse(entries);

        if (!parsed.success || !isBundledFrame(event.senderFrame)) return;

        if (parsed.data) settingsEntries.set(server.id, parsed.data);
        else settingsEntries.delete(server.id);
        changed();
      }
    );

    view.webContents.ipc.on(BridgeChannel.USE_SERVER_CLIENT, (event) => {
      if (
        event.senderFrame !== view.webContents.mainFrame ||
        !usesBundledClient(server.id)
      )
        return;

      serversLogger.info('using the interface of the server', {
        serverId: server.id
      });
      serverClientIds.add(server.id);
      view.webContents.loadURL(server.url).catch(() => {});
    });

    view.webContents.ipc.on(BridgeChannel.CLIENT_CONNECTED, () => {
      connectedClients.add(server.id);
      changed();
    });

    view.webContents.ipc.on(BridgeChannel.CLIENT_MISMATCH, (_event, value) => {
      const parsed = mismatchSchema.safeParse(value);

      if (!parsed.success) {
        return;
      }

      serversLogger.warn('client and app versions do not match', {
        serverId: server.id,
        mismatch: parsed.data
      });

      mismatches.set(server.id, parsed.data);

      changed();

      // the server already ships a newer client, an update is likely out
      if (parsed.data === 'app-outdated') {
        checkForUpdatesIfStale();
      }
    });

    view.webContents.ipc.on(BridgeChannel.SET_UNREAD, (_event, state) => {
      const parsed = unreadStateSchema.safeParse(state);

      if (!parsed.success) {
        return;
      }

      unread.set(server.id, parsed.data);
      onChange();
    });

    view.webContents.ipc.on(
      BridgeChannel.SET_VIBE_HANDSHAKE,
      (event, confirmed: unknown) => {
        if (
          !event.senderFrame ||
          event.senderFrame !== view.webContents.mainFrame ||
          !isSameOrigin(server.url, event.senderFrame.url) ||
          !connectedClients.has(server.id) ||
          typeof confirmed !== 'boolean'
        )
          return;
        if (confirmed) vibekordServers.add(server.id);
        else vibekordServers.delete(server.id);
        changed();
      }
    );

    view.webContents.ipc.on(
      BridgeChannel.SET_CONNECTION_STATE,
      (_event, state) => {
        const parsed = connectionStateSchema.safeParse(state);

        if (!parsed.success) {
          return;
        }

        connectionStates.set(server.id, parsed.data);
        if (parsed.data !== 'connected') {
          vibekordServers.delete(server.id);
          stopCapture();
        }
        // while it reconnects the ports stay open
        if (parsed.data === 'signed-out' || parsed.data === 'disconnected') {
          closeLocalPorts(server.id);
        }
        changed();
      }
    );

    view.webContents.on(
      'did-start-navigation',
      ({ url, isMainFrame, isSameDocument, initiator }) => {
        if (!isMainFrame || isSameDocument) {
          return;
        }

        if (initiator && !isSameOrigin(url, view.webContents.getURL())) {
          return;
        }

        if (settingsPane?.id === server.id) settingsDirty = false;
        pageStates.set(server.id, 'loading');
        unread.delete(server.id);
        connectionStates.delete(server.id);
        connectedClients.delete(server.id);
        vibekordServers.delete(server.id);
        mismatches.delete(server.id);
        settingsEntries.delete(server.id);
        settingsPaneIds.delete(server.id);
        voiceServerIds.delete(server.id);
        leagueFollow.cancel();
        stopCapture();
        applyBackgroundThrottling(server.id);

        clearServerHotkeys(server.id);
        closeLocalPorts(server.id);
        changed();
      }
    );

    view.webContents.on('page-favicon-updated', (_event, [favicon = '']) => {
      const previous = favicons.get(server.id);

      favicons.set(server.id, favicon);

      if (previous === undefined || previous === favicon) {
        return;
      }

      onIconChange(server.id);
    });

    view.webContents.on('did-finish-load', () => {
      if (pageStates.get(server.id) === 'error') {
        return;
      }

      serversLogger.info('page loaded', { serverId: server.id });
      recordDesktopDiagnostic('info', 'page loaded', { view: captureOwner });

      pageStates.set(server.id, 'loaded');

      changed();
    });

    view.webContents.on(
      'did-fail-load',
      (_event, errorCode, description, _url, isMainFrame) => {
        if (!isMainFrame || errorCode === ERR_ABORTED) {
          return;
        }

        serversLogger.warn('page failed to load', {
          serverId: server.id,
          errorCode,
          description
        });

        recordDesktopDiagnostic('warn', 'page failed to load', {
          view: captureOwner,
          errorCode
        });
        pageStates.set(server.id, 'error');

        changed();
      }
    );

    view.webContents.on(
      'render-process-gone',
      (_event, { reason, exitCode }) => {
        serversLogger.error('page process gone', {
          serverId: server.id,
          reason,
          exitCode
        });

        recordDesktopDiagnostic('error', 'page process gone', {
          view: captureOwner,
          reason,
          exitCode
        });
        pageStates.set(server.id, 'error');
        unread.delete(server.id);
        vibekordServers.delete(server.id);
        voiceServerIds.delete(server.id);

        stopSystemAudio(server.id);
        clearServerHotkeys(server.id);
        closeLocalPorts(server.id);
        changed();
      }
    );

    view.webContents.on('unresponsive', () => {
      serversLogger.warn('page is unresponsive', { serverId: server.id });
      recordDesktopDiagnostic('warn', 'page is unresponsive', {
        view: captureOwner
      });
    });

    view.webContents.on('responsive', () => {
      serversLogger.info('page is responsive again', { serverId: server.id });
      recordDesktopDiagnostic('info', 'page is responsive again', {
        view: captureOwner
      });
    });

    const allowPageDiagnostic = createDiagnosticRateLimit(100, 10000);
    view.webContents.on('preload-error', () => {
      recordDesktopDiagnostic('error', 'preload failed', {
        view: captureOwner
      });
    });
    view.webContents.on('console-message', ({ level, message, frame }) => {
      // the remote page has no export or filesystem privilege. accept only the
      // current approved main frame, a bounded message and fixed schema.
      if (
        !frame ||
        view.webContents.isDestroyed() ||
        frame !== view.webContents.mainFrame ||
        !isSameOrigin(server.url, frame.url) ||
        !allowPageDiagnostic()
      )
        return;
      if (message.startsWith(diagnosticPrefix)) {
        const event = parseBrowserDiagnostic(message);
        if (event)
          recordDiagnostic({
            ...event,
            at: Date.now(),
            data: { ...event.data, view: captureOwner }
          });
        return;
      }
      // arbitrary renderer console strings may contain tokens or private text.
      // keep detailed messages in DevTools, not persisted in a bug report.
      if (level === 'error') {
        pageLogger.error('page console error');
        recordDesktopDiagnostic('error', 'page console error', {
          view: captureOwner
        });
      } else if (level === 'warning') {
        pageLogger.warn('page console warning');
        recordDesktopDiagnostic('warn', 'page console warning', {
          view: captureOwner
        });
      } else if (
        nativeCaptureDiagnosticsEnabled &&
        level === 'info' &&
        message.startsWith('[capture-diagnostics] ') &&
        message.length <= 2048
      ) {
        const payload = message.slice('[capture-diagnostics] '.length);
        if (payload === 'screen receiver stats failed') {
          captureDiagnosticsLogger.warn(payload);
          return;
        }
        try {
          const result = receiverDiagnostics.safeParse(JSON.parse(payload));
          if (result.success) {
            const event = createDiagnosticEvent(
              'obs',
              'info',
              'Screen receiver stats',
              result.data
            );
            captureDiagnosticsLogger.info('Screen receiver stats', event?.data);
          }
        } catch {
          // ignore messages outside the diagnostic protocol
        }
      }
    });

    view.webContents.on('destroyed', () => {
      stopSystemAudio(server.id);
      clearServerHotkeys(server.id);
      closeLocalPorts(server.id);
    });

    let quickBindingSignature = '';
    view.webContents.ipc.handle(BridgeChannel.SET_HOTKEYS, (event, payload) => {
      const parsed = hotkeyBindingsSchema.safeParse(payload);

      if (!parsed.success) {
        return [];
      }
      // Only a main-frame binding can arm local capture via a real hotkey.
      const mainFrame =
        event.senderFrame === view.webContents.mainFrame &&
        !!event.senderFrame &&
        isSameOrigin(server.url, event.senderFrame.url);
      const bindings = parsed.data.filter(
        ({ actionId }) => actionId !== QUICK_STREAM_ACTION || mainFrame
      );

      const quickCombos: string[] = [];
      for (const binding of bindings) {
        if (binding.actionId !== QUICK_STREAM_ACTION) continue;
        const result = comboToAccelerator(binding.combo);
        if ('accelerator' in result && result.accelerator)
          quickCombos.push(result.accelerator);
      }
      const signature = JSON.stringify([...new Set(quickCombos)].sort());
      if (signature !== quickBindingSignature) {
        quickBindingSignature = signature;
        quickStream.cancel();
      }
      return setServerHotkeys(
        server.id,
        bindings,
        (actionId, phase) => {
          if (
            actionId === QUICK_STREAM_ACTION &&
            phase === 'down' &&
            !quickStream.arm(
              quickCombos,
              () => signature === quickBindingSignature
            )
          )
            return;
          view.webContents.send(BridgeChannel.HOTKEY_PRESSED, actionId, phase);
        },
        (errors) => {
          view.webContents.send(BridgeChannel.HOTKEY_ERRORS, errors);
        }
      );
    });

    view.webContents.ipc.handle(
      BridgeChannel.GET_HOTKEY_CAPABILITIES,
      getHotkeyCapabilities
    );

    const quickFrameAllowed = (frame: Electron.WebFrameMain | null) =>
      !!frame &&
      frame === view.webContents.mainFrame &&
      isSameOrigin(server.url, frame.url) &&
      quickAllowed();
    view.webContents.ipc.handle(
      BridgeChannel.PREPARE_QUICK_STREAM,
      (event, profile: unknown, allowPicker: unknown) =>
        quickFrameAllowed(event.senderFrame)
          ? quickStream.prepare(
              getGlobalMediaPreferences(server.id)?.devices ?? profile,
              allowPicker
            )
          : null
    );
    view.webContents.ipc.handle(
      BridgeChannel.VERIFY_QUICK_STREAM,
      (event, ticket: unknown, phase: unknown) =>
        quickFrameAllowed(event.senderFrame)
          ? quickStream.verify(ticket, phase)
          : false
    );
    view.webContents.ipc.handle(BridgeChannel.CANCEL_QUICK_STREAM, (event) => {
      if (
        event.senderFrame &&
        event.senderFrame === view.webContents.mainFrame &&
        isSameOrigin(server.url, event.senderFrame.url)
      )
        quickStream.cancel();
    });

    // Only the approved origin's main frame in an active voice session may
    // acquire a lease. An existing share can continue while its view is hidden.
    view.webContents.ipc.handle(
      BridgeChannel.PREPARE_LEAGUE_CAPTURE,
      (event) =>
        !!event.senderFrame &&
        event.senderFrame === view.webContents.mainFrame &&
        isSameOrigin(server.url, event.senderFrame.url) &&
        activeId === server.id &&
        voiceServerIds.has(server.id) &&
        connectedClients.has(server.id) &&
        connectionStates.get(server.id) === 'connected' &&
        leagueFollow.prepare()
    );
    view.webContents.ipc.handle(
      BridgeChannel.GET_LEAGUE_CAPTURE_TARGET,
      async (event, currentSourceId: unknown) => {
        const allowed = () =>
          !view.webContents.isDestroyed() &&
          !!event.senderFrame &&
          event.senderFrame === view.webContents.mainFrame &&
          isSameOrigin(server.url, event.senderFrame.url) &&
          voiceServerIds.has(server.id) &&
          connectedClients.has(server.id) &&
          connectionStates.get(server.id) === 'connected';
        if (!allowed()) return null;
        const target = await leagueFollow.getTarget(
          typeof currentSourceId === 'string' &&
            /^window:[1-9]\d{0,19}:0$/.test(currentSourceId)
            ? currentSourceId
            : undefined
        );
        return allowed() ? target : null;
      }
    );
    view.webContents.ipc.handle(BridgeChannel.END_LEAGUE_CAPTURE, (event) => {
      if (
        event.senderFrame &&
        event.senderFrame === view.webContents.mainFrame &&
        isSameOrigin(server.url, event.senderFrame.url)
      )
        leagueFollow.cancel();
    });
    view.webContents.on('destroyed', leagueFollow.cancel);
    view.webContents.on('render-process-gone', leagueFollow.cancel);

    view.webContents.ipc.handle(
      BridgeChannel.START_SYSTEM_AUDIO,
      async (event) => {
        if (
          !event.senderFrame ||
          event.senderFrame !== view.webContents.mainFrame ||
          !isSameOrigin(server.url, event.senderFrame.url) ||
          activeId !== server.id ||
          !voiceServerIds.has(server.id) ||
          !connectedClients.has(server.id) ||
          connectionStates.get(server.id) !== 'connected'
        ) {
          return false;
        }

        const authorized = pendingAudio;
        pendingAudio = undefined;
        if (
          !authorized ||
          Date.now() - authorized.at > SYSTEM_AUDIO_WINDOW_MS
        ) {
          return false;
        }

        if (authorized.quickWindow) {
          const generation = audioGeneration;
          const quickGeneration = quickAudioGeneration;
          const actual = await readGameWindow(authorized.quickWindow.sourceId);
          if (
            !sameGameWindow(authorized.quickWindow, actual) ||
            generation !== audioGeneration ||
            quickGeneration !== quickAudioGeneration ||
            !quickFrameAllowed(event.senderFrame) ||
            getGlobalMediaPreferences(server.id)?.devices.shareSystemAudio !==
              true
          )
            return false;
        }

        recordDesktopDiagnostic('info', 'audio route authorized', {
          view: captureOwner,
          audioMode: 'venmic'
        });
        // This is a new, picker-authorized route for the same owner.
        stopSystemAudio(server.id);
        return startSystemAudio(
          server.id,
          shouldCaptureAllAudioOutputs(),
          authorized.selection
        );
      }
    );

    view.webContents.ipc.on(BridgeChannel.SET_VOICE_ACTIVE, (_event, value) => {
      if (typeof value !== 'boolean') {
        return;
      }

      const previousVoiceServer = [...voiceServerIds].at(-1);
      voiceServerIds.delete(server.id);

      if (value) {
        voiceServerIds.add(server.id);
      } else {
        leagueFollow.cancel();
        stopCapture();
      }
      if (previousVoiceServer !== [...voiceServerIds].at(-1))
        cancelQuickStarts();

      applyBackgroundThrottling(server.id);
      onChange();
    });

    view.webContents.ipc.handle(BridgeChannel.STOP_SYSTEM_AUDIO, (event) => {
      if (event.senderFrame === view.webContents.mainFrame) clearSystemAudio();
    });

    view.webContents.ipc.on(
      BridgeChannel.SHOW_NOTIFICATION,
      (_event, payload) => {
        const parsed = notificationSchema.safeParse(payload);

        if (!parsed.success) {
          return;
        }

        const notification = parsed.data;

        showNotification(notification, serverSession, () => {
          onNotificationClick(server.id);

          // the server may have been removed while the notification was up
          if (notification.target && !view.webContents.isDestroyed()) {
            view.webContents.send(
              BridgeChannel.NOTIFICATION_CLICKED,
              notification.target
            );
          }
        }).catch((error) => {
          serversLogger.error('failed to show a notification', error);
        });
      }
    );

    view.webContents.setWindowOpenHandler(({ url, frameName }) => {
      // the page draws the running call into this window itself
      if (url === 'about:blank' && frameName === VOICE_POPOUT_NAME) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            alwaysOnTop: true,
            autoHideMenuBar: true,
            backgroundColor: VIEW_BACKGROUND,
            minWidth: 240,
            minHeight: 180
          }
        };
      }

      if (url === 'about:blank' && PLUGIN_POPOUT_NAME.test(frameName)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            autoHideMenuBar: true,
            backgroundColor: VIEW_BACKGROUND,
            minWidth: 320,
            minHeight: 240
          }
        };
      }

      openExternal(server, url);

      return { action: 'deny' };
    });

    view.webContents.on('did-create-window', (popout) => {
      // a page that moved into the window still draws with the frames of the view
      const countPopout = (change: number) => {
        openPopouts.set(server.id, (openPopouts.get(server.id) ?? 0) + change);

        // they also close because the view is gone
        if (view.webContents && !view.webContents.isDestroyed()) {
          applyBackgroundThrottling(server.id);
        }
      };

      countPopout(1);
      popout.once('closed', () => countPopout(-1));

      popout.webContents.setWindowOpenHandler(({ url }) => {
        openExternal(server, url);

        return { action: 'deny' };
      });
      popout.webContents.on('will-navigate', (event) => event.preventDefault());

      view.webContents.once('destroyed', () => {
        if (!popout.isDestroyed()) popout.close();
      });
    });

    view.webContents.on('will-navigate', (event, url) => {
      if (
        isSameOrigin(url, view.webContents.getURL()) ||
        isSameOrigin(url, server.url)
      ) {
        return;
      }

      event.preventDefault();
      openExternal(server, url);
    });

    view.setBackgroundColor(VIEW_BACKGROUND);
    view.setVisible(false);
    win.contentView.addChildView(view);
    win.contentView.addChildView(shellView);

    return view;
  };

  const getStatus = (id: string): TServerStatus => {
    if (!views.has(id)) {
      return 'idle';
    }

    const pageState = pageStates.get(id);

    if (pageState === 'error') {
      return 'error';
    }

    if (pageState !== 'loaded') {
      return 'loading';
    }

    const mismatch = mismatches.get(id);

    if (mismatch) {
      return mismatch;
    }

    // a page that never connects, like a server from before the desktop app, never reports its state either
    if (!connectedClients.has(id)) {
      return 'connected';
    }

    return connectionStates.get(id) ?? 'connecting';
  };

  const changed = () => {
    for (const waiter of waiters) {
      waiter();
    }

    onChange();
  };

  const getOrCreateView = (server: TServer) => {
    let view = views.get(server.id);

    if (!view) {
      view = createView(server);

      views.set(server.id, view);
      layout();
      view.webContents.loadURL(server.url).catch(() => {});
    }

    return view;
  };

  const waitUntilSettled = (id: string) =>
    new Promise<void>((resolve) => {
      const finish = () => {
        waiters.delete(check);
        clearTimeout(timeout);
        resolve();
      };

      const check = () => {
        const status = getStatus(id);

        if (status !== 'loading' && status !== 'connecting') {
          finish();
        }
      };

      const timeout = setTimeout(finish, LOAD_TIMEOUT_MS);

      waiters.add(check);
      check();
    });

  const load = (server: TServer) => {
    const view = getOrCreateView(server);

    if (server.id !== activeId) {
      view.setVisible(false);
    }

    return waitUntilSettled(server.id);
  };

  const has = (id: string) => views.has(id);

  const reload = (server: TServer) => {
    const view = views.get(server.id);

    if (!view) {
      return;
    }

    // the address and not reload(), a page that never loaded has nothing to reload
    view.webContents.loadURL(server.url).catch(() => {});
  };

  const show = (server: TServer) => {
    const view = getOrCreateView(server);

    for (const [id, other] of views) {
      other.setVisible(id === server.id);
    }

    // sync runs on every change, only a switch of server may take the keyboard
    if (activeId !== server.id) {
      cancelQuickStarts();
      activeId = server.id;
      view.webContents.focus();

      if (getStatus(server.id) === 'error') {
        reload(server);
      }
    }
  };

  const hideAll = () => {
    if (activeId !== null) cancelQuickStarts();
    activeId = null;

    for (const view of views.values()) {
      view.setVisible(false);
    }
  };

  const setSettingsPane = (pane: typeof settingsPane, visible: boolean) => {
    const previous = settingsPane;
    const isSamePane =
      previous?.id === pane?.id &&
      previous?.mode === pane?.mode &&
      previous?.section === pane?.section;
    if (!isSamePane) settingsDirty = false;
    settingsPane = pane;
    showSettingsPane = visible;

    const previousView = previous && views.get(previous.id);
    if (previousView && (!pane || pane.id !== previous.id)) {
      previousView.setVisible(activeId === previous.id);
      previousView.webContents.send(
        BridgeChannel.SERVER_SETTINGS_MODE_CHANGED,
        null
      );
      win.contentView.addChildView(shellView);
    }
    if (pane) {
      const view = getOrCreateView(pane.server);
      if (!visible) view.setVisible(false);
      if (!isSamePane) {
        view.webContents.send(
          BridgeChannel.SERVER_SETTINGS_SECTION_CHANGED,
          pane.section
        );
        view.webContents.send(
          BridgeChannel.SERVER_SETTINGS_MODE_CHANGED,
          pane.mode
        );
      }
    }
    if (previous || pane) layout();
  };

  const remove = (id: string) => {
    const view = views.get(id);

    if (view) {
      win.contentView.removeChildView(view);
      view.webContents.close();
      views.delete(id);
    }

    unread.delete(id);
    pageStates.delete(id);
    connectionStates.delete(id);
    connectedClients.delete(id);
    vibekordServers.delete(id);
    mismatches.delete(id);
    voiceServerIds.delete(id);
    favicons.delete(id);
    // releases anything still waiting on this server to settle
    changed();

    if (activeId === id) {
      activeId = null;
    }

    const serverSession = session.fromPartition(getPartition(id));

    serversLogger.info('server removed', { serverId: id });

    serverSession.clearStorageData().catch((error) => {
      serversLogger.error('failed to clear the server storage', error);
    });
  };

  const setLayout = (next: TLayout) => {
    const wasFull = layoutState.fullShell;

    if (
      next.railVisible === layoutState.railVisible &&
      next.fullShell === layoutState.fullShell
    ) {
      return;
    }

    layoutState = next;
    layout();

    for (const view of views.values()) {
      view.webContents.send(
        BridgeChannel.RAIL_VISIBLE_CHANGED,
        next.railVisible
      );
    }

    if (next.fullShell && !wasFull) {
      shellView.webContents.focus();
    }

    const active = activeId ? views.get(activeId) : undefined;

    if (!next.fullShell && wasFull && active) {
      active.webContents.focus();
    }
  };

  const getUnread = () => Object.fromEntries(unread);
  const getVibekordServers = () =>
    [...vibekordServers].filter((id) => getStatus(id) === 'connected');

  const getVoiceServerId = () => {
    const ids = [...voiceServerIds];

    return ids.at(-1) ?? null;
  };

  const setBackgroundThrottled = (value: boolean) => {
    backgroundThrottled = value;

    for (const id of views.keys()) {
      applyBackgroundThrottling(id);
    }
  };

  const setSpellcheckEnabled = (value: boolean) => {
    spellcheckEnabled = value;

    for (const view of views.values()) {
      view.webContents.session.setSpellCheckerEnabled(value);
    }
  };

  const setClientPreferences = (
    preferences: TClientPreferences,
    exceptId?: string
  ) => {
    for (const [id, view] of views) {
      if (id !== exceptId && usesBundledClient(id))
        view.webContents.send(
          BridgeChannel.CLIENT_PREFERENCES_CHANGED,
          preferences
        );
    }
  };

  const getSettingsEntries = () => Object.fromEntries(settingsEntries);

  const getSettingsPaneIds = () => [...settingsPaneIds];

  const setBundledClientEnabled = (value: boolean) => {
    if (bundledClientEnabled === value) return;

    bundledClientEnabled = value;
    serverClientIds.clear();

    for (const view of views.values()) {
      view.webContents.reload();
    }
  };

  win.contentView.addChildView(shellView);

  win.on('resize', layout);
  win.on('maximize', layout);
  win.on('unmaximize', layout);
  win.on('enter-full-screen', layout);
  win.on('leave-full-screen', layout);

  return {
    show,
    load,
    has,
    reload,
    getStatus,
    hideAll,
    remove,
    setLayout,
    setSettingsPane,
    hasDirtySettings: () => settingsDirty,
    getUnread,
    getVibekordServers,
    getVoiceServerId,
    setBackgroundThrottled,
    setSpellcheckEnabled,
    setBundledClientEnabled,
    setClientPreferences,
    getSettingsEntries,
    getSettingsPaneIds,
    getTunnels: tunnels.getAll,
    closeTunnel: (key: TTunnelKey) => tunnels.close(key),
    closeTunnels: tunnels.closeServer,
    getSharedServices: sharedServices.getAll,
    endSharedService: sharedServices.end,
    revokeSharedServices: sharedServices.revokeServer
  };
};

type TServerViews = ReturnType<typeof createServerViews>;

export { createServerViews, getPartition };
export type { TServerViews };
