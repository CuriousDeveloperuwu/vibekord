import { closeServerScreens } from '@/features/server-screens/actions';
import { useServerScreenInfo } from '@/features/server-screens/hooks';
import { Spinner } from '@sharkord/ui';
import { createElement, lazy, memo, Suspense, type JSX } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { CategorySettings } from './category-settings';
import { ChannelSettings } from './channel-settings';
import { ServerScreen } from './screens';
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

const ServerScreensProvider = memo(() => {
  const { t } = useTranslation('connect');
  const { isOpen, props, openServerScreen } = useServerScreenInfo();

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

  const realIsOpen = isOpen && !!component;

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
