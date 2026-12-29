import type {
  TContractActions,
  TContractCommands,
  TContractPush,
  TContractSettings,
  TContractUserData,
  TPluginActions,
  TPluginAttachment,
  TPluginBackground,
  TPluginChannelPickerProps,
  TPluginClientEvents,
  TPluginClientReactionEvent,
  TPluginComponentsMapBySlotId,
  TPluginComposer,
  TPluginConfirmOptions,
  TPluginContextMenus,
  TPluginContract,
  TPluginDialog,
  TPluginDialogOptions,
  TPluginHotkeyAction,
  TPluginHotkeyBinding,
  TPluginHotkeyPhase,
  TPluginLinkPreview,
  TPluginLinkPreviewProps,
  TPluginLinkPreviews,
  TPluginLinkRendererProps,
  TPluginMenuItem,
  TPluginMenuSlot,
  TPluginMessageComponentProps,
  TPluginMessageComponentsMap,
  TPluginMessageRenderer,
  TPluginMessageRenderers,
  TPluginMessageTarget,
  TPluginMultiPickerProps,
  TPluginNotification,
  TPluginPageParams,
  TPluginPageProps,
  TPluginPages,
  TPluginPickerProps,
  TPluginRolePickerProps,
  TPluginSendOptions,
  TPluginSinglePickerProps,
  TPluginStore,
  TPluginStoreState,
  TPluginTabs,
  TPluginTextRendererProps,
  TPluginToast,
  TPluginToastOptions,
  TPluginTunnelControls,
  TPluginUserData,
  TPluginUserPickerProps,
  TUserSettingsTab
} from '@sharkord/shared';
// deep import: the barrel is tree shakeable now that the package declares
// itself side effect free, and this does not rely on the bundler honouring it
import { getRetryAfterMs } from '@sharkord/shared/src/helpers/get-retry-after-ms';
import { PluginCapabilityType } from '@sharkord/shared/src/plugins/capabilities';
import { ChannelType } from '@sharkord/shared/src/statics/channel-type';
import {
  ChannelPermission,
  Permission
} from '@sharkord/shared/src/statics/permissions';
import { createElement, useSyncExternalStore } from 'react';
import {
  createCallAction as bindCallAction,
  createGetBudget as bindGetBudget,
  createSendMessage as bindSendMessage
} from './actions';

declare global {
  interface Window {
    /** the host store, exposed before any plugin bundle is imported */
    __SHARKORD_STORE__: TPluginStore;
  }
}

const store = window.__SHARKORD_STORE__;

/**
 * Sharkord's own actions: sending a message, selecting a channel, fetching one
 * of your HTTP routes. To call your own server actions use `createCallAction`.
 */
const actions: TPluginActions = store.actions;

/**
 * Calls your own server actions, typed by the `TPluginContract` both halves of
 * the plugin share:
 *
 * ```ts
 * const callAction = createCallAction<TSharkord>();
 * ```
 *
 * Call it once at module scope, not inside a component.
 */
const createCallAction = <C extends TPluginContract>() =>
  bindCallAction<C>(actions);

/**
 * Sends small messages to your own `ctx.clients.onMessage`, for input that needs no
 * answer. Call it once at module scope, like `createCallAction`.
 *
 * ```ts
 * const sendMessage = createSendMessage<TSharkord>();
 *
 * const { remaining, resetInMs } = await sendMessage({ x, y });
 * ```
 */
const createSendMessage = <C extends TPluginContract = TPluginContract>() =>
  bindSendMessage<C>(actions);

/** Reads what the user has left, for messages and for every action. */
const createGetBudget = () => bindGetBudget(actions);

/** listens for live client events while the component is mounted. */
const useClientEvent = <K extends keyof TPluginClientEvents>(
  event: K,
  handler: (data: TPluginClientEvents[K]) => void
) => store.hooks.useClientEvent(event, handler);

/**
 * Receives whatever your server sent through `ctx.push`. Pass the contract to
 * type the payload, or nothing to receive it as `unknown`.
 */
const usePush = <C extends TPluginContract = TPluginContract>(
  handler: (data: TContractPush<C>) => void
) => store.hooks.usePush(handler as (data: unknown) => void);

/**
 * Per-user storage for this plugin, the client half of `ctx.userData`. Pass the
 * contract to type what `data` holds and what `save` accepts.
 */
const useUserData = <C extends TPluginContract = TPluginContract>() =>
  store.hooks.useUserData() as TPluginUserData<TContractUserData<C>>;

/**
 * The settings you registered with `public: true`, with their defaults filled
 * in, so there is nothing to wait for. Re-renders when an admin changes one.
 * Pass the contract to type them.
 */
const useSettings = <C extends TPluginContract = TPluginContract>() =>
  store.hooks.useSettings() as TContractSettings<C>;

/**
 * Whether the page the component belongs to is on screen, for a `keepAlive` page
 * to pause while it is hidden. Always `true` outside a page.
 *
 * It is about the page inside Sharkord. For a window in the background there is
 * `document.visibilityState`.
 */
const usePageVisible = () => store.hooks.usePageVisible();

const useAppWindow = (): Window => window;

/**
 * The window the page is in. For a `moveLive` page it changes when the user opens the page
 * in a window of its own, so pass it to the effects that listen on it:
 *
 * ```ts
 * const pageWindow = usePageWindow();
 *
 * useEffect(() => {
 *   pageWindow.addEventListener('keydown', handleKey);
 *
 *   return () => pageWindow.removeEventListener('keydown', handleKey);
 * }, [pageWindow]);
 * ```
 */
const usePageWindow = store.hooks.usePageWindow ?? useAppWindow;

/** react to changes in the current user's access to a declared plugin permission */
const usePermission = (key: string) =>
  store.hooks.useCanUse(PluginCapabilityType.PERMISSION, key);

/**
 * Whether the user may run one of this plugin's actions, so the UI can disable
 * a button rather than let the call fail. Pass the contract to autocomplete the
 * name.
 *
 * UX only: the server checks again on every call, and it is the answer that
 * counts.
 */
const useCanUseAction = <C extends TPluginContract = TPluginContract>(
  name: keyof TContractActions<C> & string
) => store.hooks.useCanUse(PluginCapabilityType.ACTION, name);

/**
 * The same for a slash command, for UI that lists or offers them. The command
 * is refused server side either way.
 */
const useCanUseCommand = <C extends TPluginContract = TPluginContract>(
  name: keyof TContractCommands<C> & string
) => store.hooks.useCanUse(PluginCapabilityType.COMMAND, name);

/** reads and edits the draft in CHAT_ACTIONS or COMPOSER_ABOVE using the slot's IDs. */
const useComposer = (channelId: number, parentMessageId?: number) =>
  store.hooks.useComposer(channelId, parentMessageId);

/**
 * Opens, updates and closes a native dialog for this plugin, and asks for
 * confirmation with `confirm`.
 *
 * ```ts
 * const { confirm } = useDialog();
 *
 * if (!(await confirm({ title: 'Delete all entries?', variant: 'danger' }))) return;
 * ```
 */
const useDialog = () => store.hooks.useDialog();

/** shows, updates and dismisses in-app toasts belonging to this plugin. */
const useToast = () => store.hooks.useToast();

/** plays local sounds on the selected speaker at a volume from 0 to 100 (default 100). */
const useAudio = (volume?: number) => store.hooks.useAudio(volume);

/** controls the local call and reacts to individual playback volume changes. */
const useVoiceControls = () => store.hooks.useVoiceControls();

/** lists local audio devices and reacts to selection and hardware changes. */
const useVoiceDevices = () => store.hooks.useVoiceDevices();

/**
 * Registers an action the user can bind a key to, in Sharkord's Hotkeys
 * settings or with a `HotkeyInput` from `@sharkord/ui`. Keys work while the game or another app has
 * focus, when the user runs the Sharkord Bridge. The action exists while the
 * component using the hook is mounted, so a soundboard calls it once per sound.
 *
 * ```ts
 * useHotkey({ id: `play-${sound.id}`, label: sound.name }, () => play(sound));
 * ```
 *
 * `mode: 'hold'` also reports the release (`phase === 'up'`).
 */
const useHotkey = (
  action: TPluginHotkeyAction,
  handler: (phase: TPluginHotkeyPhase) => void
) => store.hooks.useHotkey(action, handler);

/**
 * Everything one of your actions needs to be bound: the key as the user should
 * read it (`display`, `undefined` while unbound) and the props of the
 * `HotkeyInput` from `@sharkord/ui`, so a control to record the key is one line.
 * It records, refuses keys the browser or OS keep and keys another action
 * already uses, and applies as soon as the user picks.
 *
 * ```tsx
 * const binding = useHotkeyBinding(id);
 *
 * return <HotkeyInput {...binding} />;
 * ```
 */
const useHotkeyBinding = (id: string): TPluginHotkeyBinding =>
  store.hooks.useHotkeyBinding(id);

/**
 * Returns a function that shows a system notification from your plugin: a
 * browser notification on the web, a native one in the desktop app.
 *
 * ```ts
 * const notify = useNotify();
 *
 * notify({
 *   title: 'Build finished',
 *   body: 'main passed in 4 minutes',
 *   icon: 'data:image/png;base64,...',
 *   data: { buildId: 42 }
 * });
 * ```
 *
 * The title is shown after your plugin's name. `icon` is an http(s) address,
 * for example one of your own routes, or a `data:image/...` url for an image
 * you generated. `blob:` urls are not supported. `data` comes back to
 * `useNotificationClick`, keep it small: it is capped at 4 KB.
 *
 * Nothing shows, without an error, when the user has not turned on plugin
 * notifications, when none of their roles may receive this plugin's
 * notifications, or when the plugin has already shown five system notifications
 * and new toasts combined in the last five seconds.
 */
const useNotify = (): ((notification: TPluginNotification) => void) =>
  store.hooks.useNotify();

/**
 * Runs when the user clicks one of your notifications, with the `data` you
 * sent it. The window is already in front by then.
 *
 * ```ts
 * useNotificationClick((data) => openBuild((data as { buildId: number }).buildId));
 * ```
 */
const useNotificationClick = (handler: (data: unknown) => void) =>
  store.hooks.useNotificationClick(handler);

const NO_TUNNEL: TPluginTunnelControls = {
  supported: false,
  status: 'closed',
  connections: 0,
  open: () => Promise.reject(new Error('Tunnels are not supported here.')),
  close: () => Promise.resolve()
};

/**
 * Opens a service of `ctx.tunnels` on the user's computer and shows its state.
 * Check `supported` first and point to the desktop app when it is false.
 *
 * ```tsx
 * const { supported, status, address, open, close } = useTunnel('session-42');
 * ```
 *
 * The port stays open when the component goes away, until `close`, the end of the
 * tunnel, a reload or a logout.
 */
const useTunnel = (tunnelId: string): TPluginTunnelControls =>
  store.hooks.useTunnel?.(tunnelId) ?? NO_TUNNEL;

/**
 * Sharkord's own searchable pickers. They list what the signed-in user can
 * see, keep up with the store and follow the theme. A single picker hands
 * `onChange` an id or `null` for none, `multiple` hands it a list.
 *
 * ```tsx
 * <ChannelPicker value={channelId} onChange={setChannelId} />
 * <RolePicker multiple value={roleIds} onChange={setRoleIds} />
 * ```
 *
 * `filter` narrows the list and gets the whole user, channel or role. Only
 * valid inside a component Sharkord renders, like the hooks.
 */
const UserPicker = (props: TPluginUserPickerProps) =>
  createElement(store.components.UserPicker, props);

const ChannelPicker = (props: TPluginChannelPickerProps) =>
  createElement(store.components.ChannelPicker, props);

const RolePicker = (props: TPluginRolePickerProps) =>
  createElement(store.components.RolePicker, props);

/**
 * Reads a slice of Sharkord's state and re-renders when it changes.
 *
 * The selector must return a stable reference for unchanged state: reading a
 * field (`(state) => state.users`) is fine, building a new array or object on
 * every call is not. Memoize those with `createSelector` from reselect.
 */
const useStoreSelector = <T>(selector: (state: TPluginStoreState) => T): T =>
  useSyncExternalStore(store.subscribe, () => selector(store.getState()));

/**
 * The address of a user's profile picture for an `img`, `undefined` for a user
 * without one. Re-renders when the picture or its access token changes.
 */
const useUserAvatarUrl = (userId: number) =>
  useStoreSelector(() => actions.getUserAvatarUrl(userId));

/** checks a visible channel's permissions as they change. global permissions still apply. */
const useChannelPermission = (
  channelId: number | undefined,
  permission: ChannelPermission
) =>
  useStoreSelector((state) => {
    if (channelId === undefined) return false;

    const permissions = state.channelPermissions?.[channelId];

    return permissions?.includes(permission) ?? false;
  });

export type {
  TJoinedMessage,
  TMessagesCursor,
  TPluginAudio,
  TPluginBudgetState,
  TPluginBudgetStatus,
  TPluginMessagePage,
  TPluginMessagePageOptions,
  TPluginVoiceControls,
  TPluginVoiceDevice,
  TPluginVoiceDevices,
  TSearchResultFile,
  TSearchResultMessage,
  TSearchResults
} from '@sharkord/shared';

export {
  actions,
  ChannelPermission,
  ChannelPicker,
  ChannelType,
  createCallAction,
  createGetBudget,
  createSendMessage,
  getRetryAfterMs,
  Permission,
  RolePicker,
  useAudio,
  useCanUseAction,
  useCanUseCommand,
  useChannelPermission,
  useClientEvent,
  useComposer,
  useDialog,
  useHotkey,
  useHotkeyBinding,
  useNotificationClick,
  useNotify,
  usePageVisible,
  usePageWindow,
  usePermission,
  usePush,
  UserPicker,
  useSettings,
  useStoreSelector,
  useToast,
  useTunnel,
  useUserAvatarUrl,
  useUserData,
  useVoiceControls,
  useVoiceDevices
};

export type {
  TPluginAttachment,
  TPluginBackground,
  TPluginChannelPickerProps,
  TPluginClientEvents,
  TPluginClientReactionEvent,
  TPluginComponentsMapBySlotId,
  TPluginComposer,
  TPluginConfirmOptions,
  TPluginContextMenus,
  TPluginDialog,
  TPluginDialogOptions,
  TPluginHotkeyAction,
  TPluginHotkeyBinding,
  TPluginHotkeyPhase,
  TPluginLinkPreview,
  TPluginLinkPreviewProps,
  TPluginLinkPreviews,
  TPluginLinkRendererProps,
  TPluginMenuItem,
  TPluginMenuSlot,
  TPluginMessageComponentProps,
  TPluginMessageComponentsMap,
  TPluginMessageRenderer,
  TPluginMessageRenderers,
  TPluginMessageTarget,
  TPluginMultiPickerProps,
  TPluginNotification,
  TPluginPageParams,
  TPluginPageProps,
  TPluginPages,
  TPluginPickerProps,
  TPluginRolePickerProps,
  TPluginSendOptions,
  TPluginSinglePickerProps,
  TPluginStoreState,
  TPluginTabs,
  TPluginTextRendererProps,
  TPluginToast,
  TPluginToastOptions,
  TPluginTunnelControls,
  TPluginUserPickerProps,
  TUserSettingsTab
};

export { captureMouse } from './capture-mouse';
