import { WebContentsView } from 'electron';
import path from 'path';
import { recordDesktopDiagnostic } from '../logs/diagnostics';
import { createLogger } from '../logs/logger';
import { getShellUrl } from '../startup/shell-protocol';

const logger = createLogger('shell');

const createShellView = () => {
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  view.webContents.on('render-process-gone', (_event, { reason, exitCode }) => {
    recordDesktopDiagnostic('error', 'shell process gone', {
      reason,
      exitCode
    });
  });
  view.webContents.on('preload-error', () => {
    recordDesktopDiagnostic('error', 'preload failed');
  });
  view.setBackgroundColor('#00000000'); // see through wherever the shell has nothing to draw, so a menu can float over a server

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  const shellUrl = new URL(devUrl || getShellUrl('index.html'));
  const isShellOrigin = (value: string) => {
    try {
      const url = new URL(value);
      return url.protocol === shellUrl.protocol && url.host === shellUrl.host;
    } catch {
      return false;
    }
  };
  // Server views have isolated sessions and their own permission handlers.
  // Only the trusted local shell may use its media permissions; the UI requests
  // capture explicitly, never at application startup or when switching servers.
  const shellSession = view.webContents.session;
  const permitted = (permission: string) =>
    [
      'media',
      'speaker-selection',
      'clipboard-sanitized-write',
      'fullscreen'
    ].includes(permission);
  shellSession.setPermissionRequestHandler(
    (contents, permission, callback, details) => {
      callback(
        contents === view.webContents &&
          permitted(permission) &&
          details.isMainFrame === true &&
          isShellOrigin(details.requestingUrl)
      );
    }
  );
  shellSession.setPermissionCheckHandler(
    (contents, permission, origin) =>
      contents === view.webContents &&
      permitted(permission) &&
      isShellOrigin(origin)
  );

  if (devUrl) {
    view.webContents.loadURL(devUrl).catch((error) => {
      logger.error('failed to load the shell', error);
    });
  } else {
    view.webContents.loadURL(getShellUrl('index.html')).catch((error) => {
      logger.error('failed to load the shell', error);
    });
  }

  return view;
};

export { createShellView };
