import {
  zSharedServiceOffer,
  type TDesktopSharedServiceUser,
  type TSharedServiceOffer
} from '@sharkord/shared';
import { app, BrowserWindow } from 'electron';
import path from 'path';
import { ShareServiceChannel } from '../../shared/share-service-channels';
import type { TServer, TShareServiceState } from '../../shared/types';
import { createLogger } from '../logs/logger';
import { detectServices } from './detect-services';

const logger = createLogger('shared-services');

const WIDTH = 520;
const HEIGHT = 680;
const PAGE = 'share-service.html';

type TAppearance = Pick<TShareServiceState, 'language' | 'theme'>;

/** the window in which the person decides what is shared. no server can draw in it */
const createShareWindow = (
  parent: BrowserWindow,
  getAppearance: () => TAppearance
) => {
  let current: { serverId: string; win: BrowserWindow } | undefined;

  const open = (
    server: TServer,
    users: TDesktopSharedServiceUser[],
    share: (offer: TSharedServiceOffer) => Promise<string | null>
  ) => {
    if (current) {
      current.win.focus();

      return;
    }

    const win = new BrowserWindow({
      parent,
      modal: process.platform !== 'darwin',
      width: WIDTH,
      height: HEIGHT,
      minWidth: 420,
      minHeight: 400,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      title: app.getName(),
      backgroundColor: '#0a0a0a',
      webPreferences: {
        preload: path.join(__dirname, '../preload/share-service.js'),
        sandbox: true,
        contextIsolation: true
      }
    });
    const { ipc } = win.webContents;

    current = { serverId: server.id, win };
    win.setMenuBarVisibility(false);
    win.on('closed', () => {
      current = undefined;
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());

    ipc.handle(ShareServiceChannel.GET_STATE, (): TShareServiceState => ({
      ...getAppearance(),
      serverName: server.name,
      users
    }));
    ipc.handle(ShareServiceChannel.DETECT, () => {
      const ownPids = new Set(app.getAppMetrics().map(({ pid }) => pid));

      return detectServices(ownPids);
    });
    ipc.handle(ShareServiceChannel.SHARE, async (_event, input: unknown) => {
      const error = await share(zSharedServiceOffer.parse(input));

      if (error === null && !win.isDestroyed()) win.close();

      return error;
    });
    ipc.handle(ShareServiceChannel.CANCEL, () => win.close());

    const devUrl = process.env.ELECTRON_RENDERER_URL;
    const loading = devUrl
      ? win.loadURL(`${devUrl}/${PAGE}`)
      : win.loadFile(path.join(__dirname, '../renderer', PAGE));

    loading.catch((error) => logger.error('failed to load the window', error));
  };

  const close = (serverId: string) => {
    if (current?.serverId === serverId) current.win.close();
  };

  return { open, close };
};

export { createShareWindow };
