import type { Session } from 'electron';
import type { TServer } from '../../shared/types';
import type { createLogger } from '../logs/logger';
import type { TMediaAccessScope } from '../servers/confirm-media-access';

const ALLOWED_PERMISSIONS = new Set([
  'media',
  'display-capture',
  'notifications',
  'fullscreen',
  'clipboard-sanitized-write'
]);

const INPUT_LOCK_PERMISSIONS = new Set(['keyboardLock', 'pointerLock']);

const isSameOrigin = (first: string, second: string) => {
  try {
    const firstUrl = new URL(first);
    const secondUrl = new URL(second);

    return firstUrl.origin !== 'null' && firstUrl.origin === secondUrl.origin;
  } catch {
    return false;
  }
};

type TServerViewPermissionParams = {
  serverSession: Pick<
    Session,
    'setPermissionRequestHandler' | 'setPermissionCheckHandler'
  >;
  server: TServer;
  serversLogger: Pick<
    ReturnType<typeof createLogger>,
    'warn' | 'info' | 'error'
  >;
  requestMediaAccess: (
    server: TServer,
    scope?: TMediaAccessScope
  ) => Promise<boolean>;
  isMediaAllowed: (serverId: string) => boolean;
  openExternal: (server: TServer, url: string) => void;
};

const registerServerViewPermissions = ({
  serverSession,
  server,
  serversLogger,
  requestMediaAccess,
  isMediaAllowed,
  openExternal
}: TServerViewPermissionParams) => {
  const approvedRedirects = new Set<string>();

  serverSession.setPermissionRequestHandler(
    (contents, permission, callback, details) => {
      if (permission === 'openExternal') {
        callback(false);

        if ('externalURL' in details && details.externalURL) {
          openExternal(server, details.externalURL);
        }

        return;
      }

      // the voice popout has no address of its own, and only the page can open it
      const isPopoutFullscreen =
        permission === 'fullscreen' &&
        details.isMainFrame &&
        details.requestingUrl === 'about:blank' &&
        contents.getURL() === 'about:blank';

      const isAllowed =
        isPopoutFullscreen ||
        ((ALLOWED_PERMISSIONS.has(permission) ||
          (details.isMainFrame && INPUT_LOCK_PERMISSIONS.has(permission))) &&
          isSameOrigin(details.requestingUrl, contents.getURL()));

      if (!isAllowed) {
        serversLogger.warn('permission refused', {
          serverId: server.id,
          permission
        });

        callback(false);

        return;
      }

      if (permission === 'media') {
        if (!details.isMainFrame) {
          callback(false);
          return;
        }

        const originalFrame = contents.mainFrame;
        const origin = new URL(details.requestingUrl).origin;
        const isCurrent = () =>
          !contents.isDestroyed() &&
          contents.mainFrame === originalFrame &&
          isSameOrigin(origin, contents.getURL());

        if (approvedRedirects.has(origin)) {
          callback(isCurrent());
          return;
        }

        const answerMediaRequest = async () => {
          try {
            const approved = await requestMediaAccess(server, {
              origin,
              isCurrent
            });
            const isGranted = approved && isCurrent();
            if (isGranted && !isSameOrigin(origin, server.url)) {
              approvedRedirects.add(origin);
            }

            serversLogger.info('media access answered', {
              serverId: server.id,
              isGranted
            });
            callback(isGranted);
          } catch (error) {
            serversLogger.error('media access request failed', error);
            callback(false);
          }
        };

        answerMediaRequest();

        return;
      }

      callback(true);
    }
  );

  serverSession.setPermissionCheckHandler(
    (contents, permission, requestingOrigin, details) => {
      if (
        contents === null ||
        !(
          ALLOWED_PERMISSIONS.has(permission) ||
          (details.isMainFrame && INPUT_LOCK_PERMISSIONS.has(permission))
        ) ||
        !isSameOrigin(requestingOrigin, contents.getURL())
      ) {
        return false;
      }

      if (permission === 'media') {
        if (!details.isMainFrame) return false;
        if (isSameOrigin(requestingOrigin, server.url)) {
          return isMediaAllowed(server.id);
        }

        const origin = new URL(requestingOrigin).origin;
        return approvedRedirects.has(origin);
      }

      return true;
    }
  );
};

export { isSameOrigin, registerServerViewPermissions };
