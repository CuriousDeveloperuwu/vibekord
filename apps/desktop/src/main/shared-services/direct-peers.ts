import { session, WebContentsView } from 'electron';
import path from 'path';
import {
  DirectPeerChannel,
  type TDirectPeerCommand,
  type TDirectPeerEvent,
  type TDirectPeerSignal
} from '../../shared/direct-peers';
import { createLogger } from '../logs/logger';

const logger = createLogger('shared-services');

const PARTITION = 'direct-peers';
const PAGE = 'about:blank';

type TDirectPeerListeners = {
  onSignal: (signal: TDirectPeerSignal) => void;
  onOpen: () => void;
  onMessage: (data: Buffer) => void;
  /** it failed or was lost. not called after `close` */
  onClose: () => void;
};

type TDirectPeerOptions = TDirectPeerListeners & {
  isInitiator: boolean;
  stunServer?: string;
};

type TDirectPeer = {
  signal: (signal: TDirectPeerSignal) => void;
  send: (data: Buffer, isReliable: boolean) => void;
  close: () => void;
};

type TOpenDirectPeer = (options: TDirectPeerOptions) => TDirectPeer;

/**
 * Connections from this computer to another one. Only the browser engine speaks webrtc,
 * so an empty page of the app that is never shown holds them. No server can reach it.
 */
const createDirectPeers = (): TOpenDirectPeer => {
  const peers = new Map<number, TDirectPeerListeners>();
  let view: WebContentsView | undefined;
  let isReady = false;
  let waiting: TDirectPeerCommand[] = [];
  let nextId = 1;

  const closeView = () => {
    const current = view;

    view = undefined;
    isReady = false;
    waiting = [];

    if (current && !current.webContents.isDestroyed()) {
      current.webContents.close();
    }
  };

  const failAll = () => {
    const lost = [...peers.values()];

    peers.clear();
    closeView();

    for (const { onClose } of lost) onClose();
  };

  const receive = (event: TDirectPeerEvent) => {
    const peer = peers.get(event.peerId);

    if (!peer) return;

    if (event.type === 'signal') peer.onSignal(event.signal);
    else if (event.type === 'open') peer.onOpen();
    else if (event.type === 'message') {
      const { buffer, byteOffset, byteLength } = event.data;

      peer.onMessage(Buffer.from(buffer, byteOffset, byteLength));
    } else {
      remove(event.peerId);
      peer.onClose();
    }
  };

  const openView = () => {
    const ownSession = session.fromPartition(PARTITION);

    // without it the addresses in the own network are hidden, and with them the way to
    // somebody in the same vpn. nothing can record here, requests are always refused
    ownSession.setPermissionCheckHandler(
      (_contents, permission) => permission === 'media'
    );
    ownSession.setPermissionRequestHandler((_contents, _permission, answer) =>
      answer(false)
    );

    const next = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, '../preload/direct-peers.js'),
        session: ownSession,
        sandbox: true,
        contextIsolation: true,
        backgroundThrottling: false
      }
    });
    const { webContents } = next;

    view = next;
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    webContents.on('will-navigate', (event) => event.preventDefault());
    webContents.on('render-process-gone', () => {
      if (view === next) failAll();
    });
    webContents.ipc.on(DirectPeerChannel.EVENT, (_event, event) => {
      if (view === next) receive(event as TDirectPeerEvent);
    });
    webContents.ipc.on(DirectPeerChannel.READY, () => {
      if (view !== next) return;

      isReady = true;

      for (const command of waiting.splice(0)) run(command);
    });
    webContents.loadURL(PAGE).catch((error) => {
      logger.error('failed to prepare direct connections', error);

      if (view === next) failAll();
    });
  };

  const run = (command: TDirectPeerCommand) => {
    if (!isReady) {
      waiting.push(command);
    } else if (view && !view.webContents.isDestroyed()) {
      view.webContents.send(DirectPeerChannel.COMMAND, command);
    }
  };

  const remove = (peerId: number) => {
    peers.delete(peerId);

    if (peers.size === 0) closeView();
  };

  return ({ isInitiator, stunServer, ...listeners }) => {
    const peerId = nextId++;

    peers.set(peerId, listeners);

    if (!view) openView();

    run({ peerId, type: 'open', isInitiator, stunServer });

    return {
      signal: (signal) => run({ peerId, type: 'signal', signal }),
      send: (data, isReliable) =>
        run({ peerId, type: 'send', data, isReliable }),
      close: () => {
        if (!peers.has(peerId)) return;

        run({ peerId, type: 'close' });
        remove(peerId);
      }
    };
  };
};

export { createDirectPeers };
export type { TDirectPeer, TDirectPeerOptions, TOpenDirectPeer };
