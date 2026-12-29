import {
  zSharedServiceOffer,
  type TDesktopSharedServiceUser,
  type TSharedServiceOffer,
  type TSharedServicePort
} from '@sharkord/shared';
import { app, BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import path from 'path';
import { z } from 'zod';
import { ShareServiceChannel } from '../../shared/share-service-channels';
import type {
  TSavedService,
  TServer,
  TShareServiceState
} from '../../shared/types';
import { createLogger } from '../logs/logger';
import { detectServices } from './detect-services';

const logger = createLogger('shared-services');

const WIDTH = 520;
const HEIGHT = 680;
const PAGE = 'share-service.html';

const shareRequestSchema = z.object({
  offer: zSharedServiceOffer,
  savedId: z.string().optional(),
  process: z.string().max(256).optional(),
  isSaved: z.boolean(),
  isDirectAllowed: z.boolean()
});

type TSavedServices = {
  get: (serverId: string) => TSavedService[];
  save: (serverId: string, service: TSavedService) => void;
  remove: (serverId: string, id: string) => void;
};

type TAppearance = Pick<TShareServiceState, 'language' | 'theme'>;

/** the window in which the person decides what is shared. no server can draw in it */
const createShareWindow = (
  parent: BrowserWindow,
  getAppearance: () => TAppearance,
  savedServices: TSavedServices
) => {
  let current: { serverId: string; win: BrowserWindow } | undefined;

  const open = (
    server: TServer,
    users: TDesktopSharedServiceUser[],
    sharedPorts: TSharedServicePort[],
    share: (
      offer: TSharedServiceOffer,
      isDirectAllowed: boolean
    ) => Promise<string | null>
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
      users,
      saved: savedServices.get(server.id),
      sharedPorts
    }));
    ipc.handle(ShareServiceChannel.DETECT, () => {
      const ownPids = new Set(app.getAppMetrics().map(({ pid }) => pid));

      return detectServices(ownPids);
    });
    ipc.handle(ShareServiceChannel.SHARE, async (_event, input: unknown) => {
      const { offer, savedId, process, isSaved, isDirectAllowed } =
        shareRequestSchema.parse(input);
      const error = await share(offer, isDirectAllowed);

      if (error !== null) return error;

      if (isSaved) {
        const id = savedId ?? randomUUID();

        savedServices.save(server.id, {
          ...offer,
          process,
          isDirectAllowed,
          id
        });
      } else if (savedId) {
        savedServices.remove(server.id, savedId);
      }

      if (!win.isDestroyed()) win.close();

      return null;
    });
    ipc.handle(ShareServiceChannel.REMOVE, (_event, savedId: unknown) =>
      savedServices.remove(server.id, z.string().parse(savedId))
    );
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
