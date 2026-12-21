import { useIsAppLoading, useIsPluginsLoading } from '@/features/app/hooks';
import {
  useDisconnectInfo,
  useInfo,
  useIsConnected
} from '@/features/server/hooks';
import { isOidcAutoRedirectSuppressed, startOidcLogin } from '@/helpers/oidc';
import {
  getLocalStorageItem,
  getSessionStorageItem,
  LocalStorageKey,
  SessionStorageKey
} from '@/helpers/storage';
import { SERVER_REFRESH_PARAM } from '@/lib/refresh-url';
import { useEffect, useRef } from 'react';
import { isHandlingOidcCallback, shouldAutoRedirectToOidc } from '../helpers';

const useOidcAutoRedirect = () => {
  const isConnected = useIsConnected();
  const isAppLoading = useIsAppLoading();
  const isPluginsLoading = useIsPluginsLoading();
  const disconnectInfo = useDisconnectInfo();
  const info = useInfo();
  const redirectAttempted = useRef(false);

  useEffect(() => {
    if (redirectAttempted.current) return;

    const query = new URLSearchParams(window.location.search);
    const resumingSession =
      query.has(SERVER_REFRESH_PARAM) &&
      !!getSessionStorageItem(SessionStorageKey.TOKEN);
    const shouldRedirect = shouldAutoRedirectToOidc({
      isAppLoading,
      isPluginsLoading,
      isConnected,
      hasDisconnectInfo: !!disconnectInfo,
      isLocalLoginDisabled: !!info?.oidcDisableLocalLogin,
      hasSavedToken:
        resumingSession ||
        !!getLocalStorageItem(LocalStorageKey.AUTO_LOGIN_TOKEN),
      isHandlingCallback: isHandlingOidcCallback(
        window.location.search,
        window.location.hash
      ),
      isSuppressed: isOidcAutoRedirectSuppressed()
    });

    if (!shouldRedirect) return;

    redirectAttempted.current = true;

    startOidcLogin();
  }, [isAppLoading, isPluginsLoading, isConnected, disconnectInfo, info]);
};

export { useOidcAutoRedirect };
