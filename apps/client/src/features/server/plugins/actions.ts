import { notifyPluginsSelector } from '@/features/app/selectors';
import { store } from '@/features/store';
import { logDebug } from '@/helpers/browser-logger';
import { getPluginBundleUrl } from '@/helpers/get-plugin-bundle-url';
import { i18n } from '@/i18n';
import { notify } from '@/lib/notifications';
import { captureConnectionGuard } from '@/lib/vibekord-connection';
import {
  parseMessageComponentsExport,
  parsePluginPages,
  parsePluginSlots,
  parsePluginTabs,
  PLUGIN_NOTIFICATION_DATA_MAX_LENGTH,
  type TCommandsMapByPlugin,
  type TPluginCapabilityAccessRule,
  type TPluginComponentsMap,
  type TPluginEphemeralResponse,
  type TPluginMessageComponentsByPlugin,
  type TPluginMetadata,
  type TPluginNotification,
  type TPluginPagesMap,
  type TPluginTabsMap
} from '@sharkord/shared';
import { toast } from 'sonner';
import { canReceivePluginNotificationsSelector } from '../selectors';
import { serverSliceActions } from '../slice';
import { getLegacyFullScreenPage } from './legacy-full-screen-page';
import { takePluginNotificationSlot } from './plugin-notification-rate-limit';
import { dismissUnloadedPluginToasts } from './plugin-toast';
import {
  pluginMetadataByIdSelector,
  pluginVersionByIdSelector
} from './selectors';

export const setPluginsMetadata = (pluginsMetadata: TPluginMetadata[]) =>
  store.dispatch(serverSliceActions.setPluginsMetadata(pluginsMetadata));

export const setPluginCommands = (commands: TCommandsMapByPlugin) =>
  store.dispatch(serverSliceActions.setPluginCommands(commands));

export const setPluginCapabilityAccess = (
  rules: TPluginCapabilityAccessRule[]
) => store.dispatch(serverSliceActions.setPluginCapabilityAccess(rules));

export const showPluginEphemeralResponse = ({
  commandName,
  status,
  response
}: TPluginEphemeralResponse) => {
  const title = `/${commandName}`;
  const options = { description: response || undefined };

  if (status === 'failed') {
    toast.error(title, options);

    return;
  }

  toast(title, options);
};

export const setPluginTabs = (tabs: TPluginTabsMap) =>
  store.dispatch(serverSliceActions.setPluginTabs(tabs));

const parsePluginTabsAndWarn = (pluginId: string, value: unknown) => {
  const tabs = parsePluginTabs(value);
  const declared = Array.isArray(value) ? value.length : 0;

  if (declared > tabs.length) {
    console.warn(
      `Plugin ${pluginId}: ignored ${declared - tabs.length} of ${declared} tabs. A tab needs a unique non reserved id, a label, and a component.`
    );
  }

  if (tabs.length > 0) logDebug(`Loaded tabs for plugin ${pluginId}:`, tabs);

  return tabs;
};

const parsePluginPagesAndWarn = (pluginId: string, value: unknown) => {
  const pages = parsePluginPages(value);
  const declared = Array.isArray(value) ? value.length : 0;

  if (declared > pages.length) {
    console.warn(
      `Plugin ${pluginId}: ignored ${declared - pages.length} of ${declared} pages. A page needs a unique id, a label, and a component.`
    );
  }

  return pages;
};

export const parsePluginModulePages = (
  pluginId: string,
  mod: { components?: Record<string, unknown>; pages?: unknown } | undefined
) => {
  const metadata = pluginMetadataByIdSelector(store.getState(), pluginId);
  const legacyPage = getLegacyFullScreenPage(mod, metadata?.name ?? pluginId);
  const pages = parsePluginPagesAndWarn(pluginId, mod?.pages);

  return legacyPage ? [legacyPage, ...pages] : pages;
};

export const loadPluginTabs = async (pluginId: string) => {
  const version = pluginVersionByIdSelector(store.getState(), pluginId);
  const isCurrent = captureConnectionGuard();

  try {
    const mod = await import(
      /* @vite-ignore */ getPluginBundleUrl(pluginId, version)
    );

    const currentVersion = pluginVersionByIdSelector(
      store.getState(),
      pluginId
    );
    if (!isCurrent() || currentVersion !== version) {
      return;
    }

    store.dispatch(
      serverSliceActions.setPluginTabsForPlugin({
        pluginId,
        tabs: parsePluginTabsAndWarn(pluginId, mod?.tabs)
      })
    );
  } catch (error) {
    if (isCurrent()) {
      console.error(`Error loading tabs for plugin ${pluginId}:`, error);
    }
  }
};

let componentsRequest = 0;

export const processPluginComponents = async (
  pluginIds: string[],
  isJoinCurrent: () => boolean = () => true
) => {
  const isConnectionCurrent = captureConnectionGuard();
  const request = ++componentsRequest;
  const isCurrent = () =>
    isConnectionCurrent() && isJoinCurrent() && request === componentsRequest;
  const componentsMap: TPluginComponentsMap = {};
  const tabsMap: TPluginTabsMap = {};
  const messageComponentsMap: TPluginMessageComponentsByPlugin = {};
  const pagesMap: TPluginPagesMap = {};

  const loadPlugin = async (pluginId: string) => {
    const version = pluginVersionByIdSelector(store.getState(), pluginId);
    const moduleUrl = getPluginBundleUrl(pluginId, version);

    logDebug(
      `Dynamically importing plugin module for plugin ${pluginId} from URL:`,
      moduleUrl
    );

    const mod = await import(/* @vite-ignore */ moduleUrl);

    logDebug('Loaded plugin module:', { pluginId, mod });

    const slots = parsePluginSlots(mod);

    logDebug(`Loaded slots for plugin ${pluginId}:`, slots);

    tabsMap[pluginId] = parsePluginTabsAndWarn(pluginId, mod?.tabs);

    messageComponentsMap[pluginId] = parseMessageComponentsExport(
      mod?.messageComponents
    );

    pagesMap[pluginId] = parsePluginModulePages(pluginId, mod);

    return slots;
  };

  const results = await Promise.allSettled(pluginIds.map(loadPlugin));

  if (!isCurrent()) return;

  results.forEach((result, index) => {
    const pluginId = pluginIds[index]!;

    componentsMap[pluginId] = {};

    if (result.status === 'fulfilled') {
      componentsMap[pluginId] = result.value;

      return;
    }

    console.error(`Error loading plugin ${pluginId}:`, result.reason);
    toast.error(i18n.t('common:failedLoadPluginUi', { pluginId }));
  });

  dismissUnloadedPluginToasts(pluginIds);
  setPluginTabs(tabsMap);

  store.dispatch(serverSliceActions.setPluginPages(pagesMap));
  store.dispatch(
    serverSliceActions.setPluginMessageComponents(messageComponentsMap)
  );
  store.dispatch(serverSliceActions.setPluginComponents(componentsMap));
};

export const sendPluginNotification = (
  pluginId: string,
  { title, body, icon, data }: TPluginNotification
) => {
  const state = store.getState();
  const isEnabled = notifyPluginsSelector(state);
  const plugin = pluginMetadataByIdSelector(state, pluginId);
  const canReceive = canReceivePluginNotificationsSelector(state, pluginId);

  if (!isEnabled || !plugin || !canReceive) {
    return;
  }

  const serializedData = data === undefined ? '' : JSON.stringify(data);

  if (serializedData.length > PLUGIN_NOTIFICATION_DATA_MAX_LENGTH) {
    logDebug(
      `plugin ${pluginId} sent notification data over the size limit, not shown`
    );

    return;
  }

  if (!takePluginNotificationSlot(pluginId, Date.now())) {
    return;
  }

  notify({
    title: i18n.t('common:pluginNotificationTitle', {
      plugin: plugin.name,
      title
    }),
    body,
    icon,
    target: { type: 'plugin', pluginId, data }
  });
};
