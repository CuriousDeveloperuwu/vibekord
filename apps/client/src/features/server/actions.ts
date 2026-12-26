import { Dialog } from '@/components/dialogs/dialogs';
import { logDebug } from '@/helpers/browser-logger';
import { isBundledClient } from '@/helpers/bundled-client';
import { getDesktopApi } from '@/helpers/desktop-api';
import { getServerHost } from '@/helpers/get-file-url';
import { playSound } from '@/helpers/sounds';
import { pushVoiceDebugEvent } from '@/helpers/voice-debug';
import { i18n } from '@/i18n';
import { createReconnectLoop } from '@/lib/reconnect-loop';
import {
  canUseBundledClient,
  setServerVersion
} from '@/lib/server-compatibility';
import { cleanup, closeClient, connectToTRPC, getTRPCClient } from '@/lib/trpc';
import {
  captureConnectionGuard,
  finishVibekordJoin,
  getVibekordJoinAttempt,
  rememberVibekordOffer,
  resetVibekordConnection
} from '@/lib/vibekord-connection';
import type { TMessageJumpToTarget } from '@/types';
import {
  type TLocale,
  type TPublicServerSettings,
  type TServerInfo
} from '@sharkord/shared';
import { TRPCClientError } from '@trpc/client';
import { throttle } from 'lodash-es';
import { toast } from 'sonner';
import { appSliceActions } from '../app/slice';
import { openDialog } from '../dialogs/actions';
import { store } from '../store';
import {
  channelReadStateByIdSelector,
  currentVoiceChannelIdSelector,
  isChannelTextVisibleByIdSelector
} from './channels/selectors';
import { startFileTokenRefresh, stopFileTokenRefresh } from './files/actions';
import {
  processPluginComponents,
  setPluginCapabilityAccess,
  setPluginCommands
} from './plugins/actions';
import { dispatchClientEvent } from './plugins/client-events';
import { dismissUnloadedPluginToasts } from './plugins/plugin-toast';
import { connectedSelector, infoSelector } from './selectors';
import { serverSliceActions } from './slice';
import {
  SoundType,
  type TActivePluginPage,
  type TDisconnectInfo
} from './types';

let unsubscribeFromServer: (() => void) | null = null;

export const setConnected = (status: boolean) => {
  store.dispatch(serverSliceActions.setConnected(status));
};

export const resetServerState = () => {
  dismissUnloadedPluginToasts([]);
  store.dispatch(serverSliceActions.resetState());
};

export const setDisconnectInfo = (info: TDisconnectInfo | undefined) => {
  store.dispatch(serverSliceActions.setDisconnectInfo(info));
};

export const setDmsOpen = (open: boolean) => {
  store.dispatch(serverSliceActions.setDmsOpen(open));
};

export const setPublicServerSettings = (
  settings: TPublicServerSettings | undefined
) => {
  store.dispatch(serverSliceActions.setPublicSettings(settings));
};

export const setInfo = (info: TServerInfo | undefined) => {
  store.dispatch(serverSliceActions.setInfo(info));
};

export const setActivePluginPage = (page: TActivePluginPage | undefined) => {
  store.dispatch(serverSliceActions.setActivePluginPage(page));
};

export const connect = async () => {
  const state = store.getState();
  const info = infoSelector(state);

  if (!info) {
    throw new Error('Failed to fetch server info');
  }

  const { serverId } = info;

  const host = getServerHost();
  const trpc = connectToTRPC(host);
  const attempt = resetVibekordConnection();
  const isCurrent = captureConnectionGuard();

  try {
    const { hasPassword, handshakeHash, serverVersion, vibekordOffer } =
      await trpc.others.handshake.query();
    if (!isCurrent()) return false;
    rememberVibekordOffer(attempt, handshakeHash, vibekordOffer);

    setServerVersion(serverVersion);

    const leaveBundledClient = isBundledClient()
      ? getDesktopApi()?.useServerClient
      : undefined;

    if (leaveBundledClient) {
      const isSupported = canUseBundledClient(
        serverVersion,
        VITE_APP_VERSION,
        !!vibekordOffer
      );

      if (!isSupported) {
        leaveBundledClient();
        return true;
      }
    } else if (!import.meta.env.DEV && serverVersion !== VITE_APP_VERSION) {
      openDialog(Dialog.SERVER_UPDATED);
      return true;
    }

    if (hasPassword) {
      // show password prompt
      openDialog(Dialog.SERVER_PASSWORD, { handshakeHash, serverId });
      return true;
    }

    const result = await joinServer(handshakeHash);
    if (!result || !result.isCurrent()) return false;

    if (result.showWelcomeDialog) {
      openDialog(Dialog.WELCOME_PROFILE_SETUP);
    }

    return true;
  } catch (error) {
    if (!isCurrent()) return false;
    throw error;
  }
};

let joinRequest = 0;

export const joinServer = async (handshakeHash: string, password?: string) => {
  const attempt = getVibekordJoinAttempt(handshakeHash);
  // a baseline Sharkord handshake also has a pending attempt, with a null offer
  if (!attempt) return;

  const trpc = getTRPCClient();
  const isConnectionCurrent = captureConnectionGuard();
  const request = ++joinRequest;
  const isCurrent = () => isConnectionCurrent() && request === joinRequest;

  try {
    const data = await trpc.others.joinServer.query({
      handshakeHash,
      password,
      locale: i18n.resolvedLanguage as TLocale,
      clientVersion: VITE_APP_VERSION,
      ...(attempt.offer ? { vibekordOffer: attempt.offer } : {})
    });
    if (!isCurrent()) return;

    // Join data contains private room metadata and signed file URLs.
    logDebug('joinServer succeeded');

    const { initSubscriptions } = await import('./subscriptions');
    if (!isCurrent()) return;

    try {
      unsubscribeFromServer?.();
    } catch (error) {
      logDebug('failed to unsubscribe stale subscriptions', error);
    }

    unsubscribeFromServer = initSubscriptions();

    store.dispatch(serverSliceActions.setInitialData(data));
    finishVibekordJoin(attempt, data.vibekord);

    startFileTokenRefresh();
    setPluginCommands(data.commands);
    setPluginCapabilityAccess(data.pluginCapabilityAccess);

    await processPluginComponents(data.pluginIdsWithComponents, isCurrent);
    if (!isCurrent()) return;

    return {
      showWelcomeDialog: data.showWelcomeDialog,
      isCurrent
    };
  } catch (error) {
    if (!isCurrent()) return;
    throw error;
  }
};

export const disconnectFromServer = () => {
  stopFileTokenRefresh();
  cleanup();
  unsubscribeFromServer?.();
};

let reconnectDisconnectInfo: TDisconnectInfo | undefined;

const abandonReconnect = () => {
  const info = reconnectDisconnectInfo;
  cleanup();
  setDisconnectInfo(info);
  playSound(SoundType.SERVER_DISCONNECTED);
};

// Each failed transport gets exactly one retry. A fresh socket must repeat
// handshake and join before protected subscriptions/media can recover.
const reconnectLoop = createReconnectLoop({
  attempt: async (isCurrent) => {
    try {
      const completed = await connect();
      if (!isCurrent()) return 'retry';
      if (!completed) {
        closeClient();
        return 'retry';
      }
      // A password or version dialog is not a successful authenticated join.
      return connectedSelector(store.getState()) ? 'connected' : 'interaction';
    } catch (error) {
      if (!isCurrent()) return 'retry';
      logDebug('reconnect attempt failed', error);
      pushVoiceDebugEvent('error', 'reconnect attempt failed', {
        error: String(error)
      });
      const terminal =
        error instanceof TRPCClientError &&
        (error.data?.code === 'UNAUTHORIZED' ||
          error.data?.code === 'FORBIDDEN');
      closeClient();
      return terminal ? 'terminal' : 'retry';
    }
  },
  onTimeout: () => {
    if (connectedSelector(store.getState())) return 'connected';
    pushVoiceDebugEvent('ws', 'reconnect handshake timed out', {});
    // This also invalidates the pending handshake/join so a late reply cannot
    // attach stale subscriptions to the next socket.
    closeClient();
    return 'retry';
  },
  onScheduled: (attempt, maxAttempts, delay) => {
    if (attempt === 1) {
      playSound(SoundType.SERVER_RECONNECTING);
      dispatchClientEvent('connection:lost', {});
    }
    pushVoiceDebugEvent('ws', 'reconnect scheduled', {
      attempt,
      delay,
      code: reconnectDisconnectInfo?.code,
      reason: reconnectDisconnectInfo?.reason
    });
    store.dispatch(
      serverSliceActions.setReconnect({
        attempt,
        maxAttempts,
        nextAttemptAt: Date.now() + delay
      })
    );
  },
  onStarted: (attempt, maxAttempts) => {
    store.dispatch(
      serverSliceActions.setReconnect({
        attempt,
        maxAttempts,
        nextAttemptAt: null
      })
    );
  },
  onSettled: (outcome) => {
    if (outcome === 'exhausted' || outcome === 'terminal') {
      abandonReconnect();
      return;
    }
    cancelReconnect();
    if (outcome === 'connected') {
      playSound(SoundType.SERVER_RECONNECTED);
      dispatchClientEvent('connection:restored', {});
      pushVoiceDebugEvent('ws', 'reconnected', {
        voiceChannelId: currentVoiceChannelIdSelector(store.getState())
      });
    }
  }
});

export const cancelReconnect = () => {
  reconnectLoop.cancel();
  reconnectDisconnectInfo = undefined;
  store.dispatch(serverSliceActions.setReconnect(null));
};

export const reconnectToServer = (info: TDisconnectInfo) => {
  if (!reconnectLoop.active && !connectedSelector(store.getState())) {
    setConnected(false);
    cleanup();
    return;
  }
  reconnectDisconnectInfo = info;
  // Publish retry ownership before AutoLogin can see a disconnected state.
  reconnectLoop.start();
  setConnected(false);
};

export const jumpToMessage = (target: TMessageJumpToTarget) => {
  store.dispatch(appSliceActions.setMessageJumpTarget(target));

  if (target.isDm) {
    setDmsOpen(true);
    store.dispatch(appSliceActions.setSelectedDmChannelId(target.channelId));

    return;
  }

  setDmsOpen(false);
  store.dispatch(appSliceActions.setSelectedDmChannelId(undefined));
  store.dispatch(serverSliceActions.setSelectedChannelId(target.channelId));

  const state = store.getState();

  if (isChannelTextVisibleByIdSelector(state, target.channelId)) {
    markChannelAsRead(target.channelId);
  }
};

export const markChannelAsRead = async (
  channelId: number,
  force: boolean = false
) => {
  const state = store.getState();
  const unreadCount = channelReadStateByIdSelector(state, channelId);

  if (!force && unreadCount === 0) {
    return;
  }

  if (unreadCount > 0) {
    store.dispatch(
      serverSliceActions.setChannelReadState({ channelId, count: 0 })
    );
  }

  try {
    const trpc = getTRPCClient();

    await trpc.channels.markAsRead.mutate({ channelId });
  } catch {
    if (unreadCount > 0) {
      store.dispatch(
        serverSliceActions.setChannelReadState({
          channelId,
          count: unreadCount
        })
      );
    }
  }
};

const MARK_AS_READ_THROTTLE_MS = 2_000;
const markAsReadThrottles = new Map<number, () => void>();

export const markVisibleChannelAsRead = (channelId: number) => {
  let markAsRead = markAsReadThrottles.get(channelId);

  if (!markAsRead) {
    markAsRead = throttle(() => {
      markChannelAsRead(channelId, true);
    }, MARK_AS_READ_THROTTLE_MS);

    markAsReadThrottles.set(channelId, markAsRead);
  }

  markAsRead();
};

window.useToken = async (token: string) => {
  const trpc = getTRPCClient();

  try {
    const { showServerWizard } = await trpc.others.useSecretToken.mutate({
      token
    });

    toast.success(i18n.t('common:nowServerOwner'));

    if (showServerWizard) {
      openDialog(Dialog.SERVER_WIZARD);
    }
  } catch {
    toast.error(i18n.t('common:invalidAccessToken'));
  }
};

window.sharkordDebug = {
  ...window.sharkordDebug,
  openSoundsModal: () => openDialog(Dialog.SOUNDS)
};
