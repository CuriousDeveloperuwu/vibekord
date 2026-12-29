import { useSyncExternalStore } from 'react';
import { getDesktopApi } from './desktop-api';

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

const STYLES = 'style, link[rel="stylesheet"]';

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

const mirrorAppearance = (target: Document) => {
  const source = document.documentElement;
  const copyAttributes = () => {
    for (const { name, value } of source.attributes) {
      target.documentElement.setAttribute(name, value);
    }
  };

  copyAttributes();
  target.title = document.title;
  target.body.className = document.body.className;

  const copyStyle = (node: Node) => {
    if (!(node instanceof HTMLElement) || !node.matches(STYLES)) return;

    const copy = target.importNode(node, true);

    // a new window has no address of its own to resolve a relative one against
    if (node instanceof HTMLLinkElement) copy.setAttribute('href', node.href);
    target.head.append(copy);
  };

  document.querySelectorAll(STYLES).forEach(copyStyle);

  const observer = new MutationObserver(copyAttributes);
  observer.observe(source, { attributes: true });

  // parts of the client load their styles on first use, such as the emoji picker
  const styleObserver = new MutationObserver((mutations) => {
    for (const { addedNodes } of mutations) addedNodes.forEach(copyStyle);
  });
  styleObserver.observe(document.head, { childList: true });

  return () => {
    observer.disconnect();
    styleObserver.disconnect();
  };
};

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
