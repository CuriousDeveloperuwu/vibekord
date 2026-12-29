import { useSyncExternalStore } from 'react';
import { getDesktopApi } from './desktop-api';
import { mirrorAppearance } from './mirror-appearance';

type TDocumentPictureInPicture = {
  requestWindow: (options: {
    width: number;
    height: number;
  }) => Promise<Window>;
};

const WIDTH = 720;
const HEIGHT = 440;
// the desktop app only allows a window with this name, see server-views.ts
const WINDOW_NAME = 'vibekord-voice-popout';

let popout: Window | undefined;
let stopMirroring: (() => void) | undefined;
const listeners = new Set<() => void>();

const setPopout = (next: Window | undefined) => {
  popout = next;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getPopout = () => popout;

const requestPopoutWindow = async () => {
  const { documentPictureInPicture } = window as Window & {
    documentPictureInPicture?: TDocumentPictureInPicture;
  };

  // electron has the api, but refuses it
  if (documentPictureInPicture && !getDesktopApi()) {
    return documentPictureInPicture.requestWindow({
      width: WIDTH,
      height: HEIGHT
    });
  }

  return window.open(
    'about:blank',
    WINDOW_NAME,
    `popup,width=${WIDTH},height=${HEIGHT}`
  );
};

const closeVoicePopout = () => {
  const current = popout;

  if (!current) return;

  stopMirroring?.();
  stopMirroring = undefined;
  setPopout(undefined);
  current.close();
};

const openVoicePopout = async () => {
  if (popout && !popout.closed) {
    popout.focus();
    return true;
  }

  const next = await requestPopoutWindow().catch(() => null);

  if (!next) return false;

  stopMirroring = mirrorAppearance(next.document);
  next.addEventListener('pagehide', () => {
    if (popout === next) closeVoicePopout();
  });
  setPopout(next);

  return true;
};

const useVoicePopout = () =>
  useSyncExternalStore(subscribe, getPopout, () => undefined);

export { closeVoicePopout, openVoicePopout, useVoicePopout };
