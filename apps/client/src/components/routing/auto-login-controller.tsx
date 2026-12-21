import { Dialog } from '@/components/dialogs/dialogs';
import { setIsAutoConnecting } from '@/features/app/actions';
import { useIsAppLoading, useIsPluginsLoading } from '@/features/app/hooks';
import { useDialogInfo } from '@/features/dialogs/hooks';
import { connect } from '@/features/server/actions';
import {
  useDisconnectInfo,
  useIsConnected,
  useIsReconnecting
} from '@/features/server/hooks';
import {
  getLocalStorageItem,
  getLocalStorageItemBool,
  getSessionStorageItem,
  LocalStorageKey,
  removeLocalStorageItem,
  SessionStorageKey,
  setSessionStorageItem
} from '@/helpers/storage';
import { SERVER_REFRESH_PARAM } from '@/lib/refresh-url';
import { memo, useEffect, useRef } from 'react';

const AutoLoginController = memo(() => {
  const isConnected = useIsConnected();
  const isReconnecting = useIsReconnecting();
  const { openDialog, isOpen } = useDialogInfo();
  const isAppLoading = useIsAppLoading();
  const isPluginsLoading = useIsPluginsLoading();
  const disconnectInfo = useDisconnectInfo();
  const autoLoginAttempted = useRef(false);

  useEffect(() => {
    if (
      isAppLoading ||
      isPluginsLoading ||
      isConnected ||
      isReconnecting ||
      (isOpen &&
        (openDialog === Dialog.SERVER_PASSWORD ||
          openDialog === Dialog.SERVER_UPDATED)) ||
      disconnectInfo ||
      autoLoginAttempted.current
    ) {
      // ignore if the app is not done loading, if we're already connected or in the process of connecting
      return;
    }

    const autoLoginEnabled = getLocalStorageItemBool(
      LocalStorageKey.AUTO_LOGIN,
      true
    );

    const location = new URL(window.location.href);
    const refreshToken = location.searchParams.has(SERVER_REFRESH_PARAM)
      ? getSessionStorageItem(SessionStorageKey.TOKEN)
      : undefined;
    const savedToken =
      refreshToken ??
      (autoLoginEnabled
        ? getLocalStorageItem(LocalStorageKey.AUTO_LOGIN_TOKEN)
        : undefined);

    if (!savedToken) return;

    autoLoginAttempted.current = true;

    setIsAutoConnecting(true);
    setSessionStorageItem(SessionStorageKey.TOKEN, savedToken);

    connect()
      .catch(() => {
        // token expired or invalid, drop it so the user
        // sees the connect screen and can log in manually
        removeLocalStorageItem(LocalStorageKey.AUTO_LOGIN_TOKEN);
      })
      .finally(() => {
        // reset auto-login attempt state so if the user logs out and back in they can try auto-login again
        autoLoginAttempted.current = false;
        setIsAutoConnecting(false);
      });
  }, [
    isAppLoading,
    isPluginsLoading,
    isConnected,
    isReconnecting,
    disconnectInfo,
    openDialog,
    isOpen
  ]);

  return null;
});

export { AutoLoginController };
