import { ChannelPicker, RolePicker, UserPicker } from '@/components/pickers';
import { store } from '@/features/store';
import { getFileUrl } from '@/helpers/get-file-url';
import { getPluginRouteUrl } from '@/helpers/get-plugin-route-url';
import { getSessionStorageItem, SessionStorageKey } from '@/helpers/storage';
import { getTRPCClient } from '@/lib/trpc';
import type { TPluginActions, TPluginStore } from '@sharkord/shared';
import { UploadHeaders } from '@sharkord/shared';
import { setSelectedChannelId } from '../channels/actions';
import { selectedChannelIdSelector } from '../channels/selectors';
import { mapStateToPluginState } from '../selectors';
import { userByIdSelector } from '../users/selectors';
import { sendPluginNotification } from './actions';
import { messageActions } from './message-actions';
import { navigationActions } from './navigation';
import { onPluginNotificationClick } from './notification-click-registry';
import { usePluginPageVisible } from './page-visible-context';
import { usePluginPageWindow } from './page-window-context';
import { onPluginPush } from './push-registry';
import { useClientEvent } from './use-client-event';
import { usePluginAudio } from './use-plugin-audio';
import { usePluginCanUse } from './use-plugin-can-use';
import { usePluginComposer } from './use-plugin-composer';
import { usePluginDialog } from './use-plugin-dialog';
import { usePluginHotkey, usePluginHotkeyBinding } from './use-plugin-hotkey';
import { usePluginNotificationClick } from './use-plugin-notification-click';
import { usePluginNotify } from './use-plugin-notify';
import { usePluginPlaybackDeviceId } from './use-plugin-playback-device-id';
import { usePluginPush } from './use-plugin-push';
import { usePluginSettings } from './use-plugin-settings';
import { usePluginToast } from './use-plugin-toast';
import { usePluginTunnel } from './use-plugin-tunnel';
import { usePluginUserData } from './use-plugin-user-data';
import { usePluginVoiceControls } from './use-plugin-voice-controls';
import { usePluginVoiceDevices } from './use-plugin-voice-devices';

const pluginActions: TPluginActions = {
  ...navigationActions,
  ...messageActions,
  selectChannel: (channelId: number) => {
    setSelectedChannelId(channelId);
  },
  executePluginAction: async <TResponse = unknown, TPayload = unknown>(
    pluginId: string,
    actionName: string,
    payload?: TPayload
  ) => {
    const trpc = getTRPCClient();
    const state = store.getState();

    return trpc.plugins.executeAction.mutate({
      pluginId,
      actionName,
      payload,
      channelId: selectedChannelIdSelector(state)
    }) as Promise<TResponse>;
  },
  fetchPluginRoute: (pluginId: string, path: string, init?: RequestInit) =>
    fetch(getPluginRouteUrl(pluginId, path), {
      ...init,
      headers: {
        ...init?.headers,
        [UploadHeaders.TOKEN]:
          getSessionStorageItem(SessionStorageKey.TOKEN) ?? ''
      }
    }),
  getUserData: async (pluginId: string) => {
    const trpc = getTRPCClient();

    return trpc.plugins.getUserData.query({ pluginId });
  },
  setUserData: async (pluginId: string, data: Record<string, unknown>) => {
    const trpc = getTRPCClient();

    await trpc.plugins.setUserData.mutate({ pluginId, data });
  },
  onPush: (pluginId: string, handler: (data: unknown) => void) =>
    onPluginPush(pluginId, handler),
  sendPluginMessage: async (pluginId, data) => {
    const trpc = getTRPCClient();

    return trpc.plugins.sendMessage.mutate({ pluginId, data });
  },
  getPluginBudget: async (pluginId) => {
    const trpc = getTRPCClient();

    return trpc.plugins.getBudget.query({ pluginId });
  },
  getUserAvatarUrl: (userId) => {
    const user = userByIdSelector(store.getState(), userId);

    return getFileUrl(user?.avatar) || undefined;
  },
  notify: (pluginId, notification) => {
    sendPluginNotification(pluginId, notification);
  },
  onNotificationClick: (pluginId, handler) =>
    onPluginNotificationClick(pluginId, handler)
};

const pluginStore: TPluginStore = {
  getState: () => mapStateToPluginState(store.getState()),
  subscribe: (listener: () => void) => store.subscribe(listener),
  actions: pluginActions,
  hooks: {
    useClientEvent,
    useAudio: usePluginAudio,
    useVoiceControls: usePluginVoiceControls,
    useVoiceDevices: usePluginVoiceDevices,
    useComposer: usePluginComposer,
    useDialog: usePluginDialog,
    useToast: usePluginToast,
    useTunnel: usePluginTunnel,
    useUserData: usePluginUserData,
    useSettings: usePluginSettings,
    usePush: usePluginPush,
    useCanUse: usePluginCanUse,
    useHotkey: usePluginHotkey,
    useHotkeyBinding: usePluginHotkeyBinding,
    useNotify: usePluginNotify,
    useNotificationClick: usePluginNotificationClick,
    usePageVisible: usePluginPageVisible,
    usePageWindow: usePluginPageWindow,
    usePlaybackDeviceId: usePluginPlaybackDeviceId
  },
  components: {
    UserPicker,
    ChannelPicker,
    RolePicker
  }
};

const exposePluginStore = () => {
  window.__SHARKORD_STORE__ = pluginStore;
};

export { exposePluginStore, pluginActions, pluginStore };
