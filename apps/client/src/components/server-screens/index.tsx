import { closeServerScreens } from '@/features/server-screens/actions';
import { useServerScreenInfo } from '@/features/server-screens/hooks';
import {
  useCan,
  useIsConnected,
  useUserSettingsPlugins
} from '@/features/server/hooks';
import { getDesktopApi } from '@/helpers/desktop-api';
import { Permission, type TDesktopSettingsMode } from '@sharkord/shared';
import { Spinner } from '@sharkord/ui';
import {
  createElement,
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useState,
  type JSX
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { CategorySettings } from './category-settings';
import { ChannelSettings } from './channel-settings';
import { ServerScreen } from './screens';
import { SERVER_SETTINGS_PERMISSIONS } from './server-settings/permissions';
const ServerSettings = lazy(async () => {
  const { ServerSettings } = await import('./server-settings');
  return { default: ServerSettings };
});

const UserSettings = lazy(async () => {
  const { UserSettings } = await import('./user-settings');
  return { default: UserSettings };
});

const ScreensMap = {
  [ServerScreen.SERVER_SETTINGS]: ServerSettings,
  [ServerScreen.CHANNEL_SETTINGS]: ChannelSettings,
  [ServerScreen.USER_SETTINGS]: UserSettings,
  [ServerScreen.CATEGORY_SETTINGS]: CategorySettings
};

const portalRoot = document.getElementById('portal')!;

const closeEmbeddedSettings = () => {
  const desktopApi = getDesktopApi();
  desktopApi?.closeServerSettings?.().catch(console.error);
};

const ServerScreensProvider = memo(() => {
  const { t } = useTranslation('connect');
  const { isOpen, props, openServerScreen } = useServerScreenInfo();

  const isConnected = useIsConnected();
  const can = useCan();
  const plugins = useUserSettingsPlugins();
  const [mode, setMode] = useState<TDesktopSettingsMode | null>(null);
  const [section, setSection] = useState<string | null>(null);
  const canAdminister = SERVER_SETTINGS_PERMISSIONS.some((permission) =>
    can(permission)
  );
  const canUsePlugins = can(Permission.USE_PLUGINS);

  useEffect(() => {
    const desktopApi = getDesktopApi();
    if (!desktopApi?.getServerSettingsMode) return;

    let current = true;
    const unsubscribe = desktopApi.onServerSettingsMode?.((next) => {
      current = false;
      setMode(next);
    });
    desktopApi
      .getServerSettingsMode()
      .then((next) => {
        if (current) setMode(next);
      })
      .catch(console.error);

    return () => {
      current = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    const desktopApi = getDesktopApi();

    return desktopApi?.onServerSettingsSection?.(setSection);
  }, []);

  // lets the desktop app list these entries next to its own
  useEffect(() => {
    const report = getDesktopApi()?.setServerSettingsEntries;

    if (!report || !isConnected) return;

    report({
      canAdminister,
      plugins: canUsePlugins
        ? plugins.map(({ pluginId, name }) => ({ id: pluginId, name }))
        : []
    });

    return () => report(null);
  }, [isConnected, canAdminister, canUsePlugins, plugins]);

  const showAccount = useCallback(() => setMode('account'), []);
  const showAdmin = useCallback(() => setMode('admin'), []);
  let component: JSX.Element | null = null;

  if (openServerScreen && ScreensMap[openServerScreen]) {
    const baseProps = {
      ...props,
      isOpen,
      close: closeServerScreens
    };

    // @ts-expect-error - é lidar irmoum
    component = createElement(ScreensMap[openServerScreen], baseProps);
  }

  const embedded = mode !== null && isConnected;

  if (embedded) {
    if (mode === 'admin' && canAdminister) {
      component = (
        <ServerSettings
          isOpen
          embedded
          close={closeEmbeddedSettings}
          switchSettings={section === null ? showAccount : undefined}
        />
      );
    } else {
      component = (
        <UserSettings
          isOpen
          embedded
          close={closeEmbeddedSettings}
          section={section ?? undefined}
          switchSettings={
            canAdminister && section === null ? showAdmin : undefined
          }
        />
      );
    }
  }

  const realIsOpen = (isOpen || embedded) && !!component;

  if (realIsOpen) {
    portalRoot.style.display = 'block';
  } else {
    portalRoot.style.display = 'none';
  }

  if (!realIsOpen) return null;

  return createPortal(
    <Suspense
      fallback={
        <Spinner size="lg" role="status" aria-label={t('loadingApp')} />
      }
    >
      {component}
    </Suspense>,
    portalRoot
  );
});

export { ServerScreensProvider };
