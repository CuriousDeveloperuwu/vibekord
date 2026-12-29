import type { TActivePluginPage } from '@/features/server/types';
import { useSyncExternalStore } from 'react';
import { mirrorAppearance } from './mirror-appearance';

type TPluginPopout = TActivePluginPage & {
  key: string;
  window: Window;
  /** the page moved here as it was and still belongs to the app */
  isLive: boolean;
};

type TPluginWindow = Window & Record<string, unknown>;

const WIDTH = 1100;
const HEIGHT = 720;
// the desktop app only allows windows with names like this, see server-views.ts
const WINDOW_NAME = 'vibekord-plugin-popout';
const LOADED = '__VIBEKORD_PLUGIN_LOADED__';

let opened = 0;
let popouts: TPluginPopout[] = [];
const listeners = new Set<() => void>();

const setPopouts = (next: TPluginPopout[]) => {
  popouts = next;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

const getPopouts = () => popouts;

const findPopout = (key: string) =>
  popouts.find((popout) => popout.key === key);

const closePluginPopout = (key: string) => {
  const popout = findPopout(key);

  if (!popout) return;

  // first, so that the plugin can still clean up in its window
  setPopouts(popouts.filter((entry) => entry !== popout));
  popout.window.close();
};

const closePluginPopouts = () => {
  for (const { key } of popouts) closePluginPopout(key);
};

const focusPluginPopout = (key: string) => {
  const popout = findPopout(key);

  popout?.window.focus();
};

const setPluginPopoutParams = (
  key: string,
  params: TActivePluginPage['params']
) => {
  setPopouts(
    popouts.map((popout) =>
      popout.key === key ? { ...popout, params } : popout
    )
  );
};

/** every page gets a window of its own, next to each other and to the voice window */
const openPluginPopout = (
  key: string,
  { pluginId, pageId, params }: TActivePluginPage,
  title: string,
  isLive = false
) => {
  if (findPopout(key)) {
    focusPluginPopout(key);

    return true;
  }

  opened += 1;

  const next = window.open(
    'about:blank',
    `${WINDOW_NAME}-${opened}`,
    `popup,width=${WIDTH},height=${HEIGHT}`
  );

  if (!next) return false;

  const stopMirroring = mirrorAppearance(next.document);

  next.document.title = title;
  next.addEventListener('pagehide', () => {
    stopMirroring();
    closePluginPopout(key);
  });
  setPopouts([
    ...popouts,
    { key, pluginId, pageId, params, window: next, isLive }
  ]);

  return true;
};

/**
 * Loads plugins once more inside a window. Their code then has the document, the
 * keyboard and the animation frames of that window, and React and the store of this one.
 */
const importInPopout = (target: Window, urls: string[]) =>
  new Promise<PromiseSettledResult<unknown>[]>((resolve, reject) => {
    const popout = target as unknown as TPluginWindow;

    for (const name of Object.keys(window)) {
      if (name.startsWith('__SHARKORD_')) {
        popout[name] = (window as unknown as TPluginWindow)[name];
      }
    }

    popout[LOADED] = resolve;

    const code = `Promise.allSettled(${JSON.stringify(urls)}.map((url) => import(url))).then(window.${LOADED})`;
    const source = URL.createObjectURL(
      new Blob([code], { type: 'text/javascript' })
    );
    const script = target.document.createElement('script');

    script.src = source;
    script.onload = () => URL.revokeObjectURL(source);
    script.onerror = () => {
      URL.revokeObjectURL(source);
      reject(new Error('The plugins could not be loaded'));
    };
    target.document.head.append(script);
  });

const usePluginPopouts = () =>
  useSyncExternalStore(subscribe, getPopouts, getPopouts);

export {
  closePluginPopout,
  closePluginPopouts,
  focusPluginPopout,
  importInPopout,
  openPluginPopout,
  setPluginPopoutParams,
  usePluginPopouts
};
export type { TPluginPopout };
