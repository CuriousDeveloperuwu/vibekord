import { store } from '@/features/store';
import { logDebug } from '@/helpers/browser-logger';
import type { getTRPCClient } from '@/lib/trpc';
import { getRetryAfterMs } from '@sharkord/shared';
import { activeSidebarPluginPageSelector } from '../selectors';

const getActivePage = () => {
  const page = activeSidebarPluginPageSelector(store.getState());

  if (!page) return null;

  const { pluginId, pageId } = page;

  return { pluginId, pageId };
};

// tells the server which plugin page this connection shows. one request at a time, so quick
// navigation cannot arrive out of order and only the page it ends on matters
const reportActivePage = (trpc: ReturnType<typeof getTRPCClient>) => {
  const nothing = JSON.stringify(null);
  let reported = nothing;
  let sending = false;
  let stopped = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const flush = async () => {
    if (sending || stopped || retryTimer) return;

    sending = true;

    while (!stopped) {
      const page = getActivePage();
      const key = JSON.stringify(page);

      if (key === reported) break;

      try {
        await trpc.plugins.setActivePage.mutate(page);

        reported = key;
      } catch (error) {
        const retryAfterMs = getRetryAfterMs(error);

        logDebug('Failed to report the active plugin page', { error });

        if (retryAfterMs === undefined) {
          reported = key;

          continue;
        }

        retryTimer = setTimeout(() => {
          retryTimer = undefined;
          flush();
        }, retryAfterMs);

        break;
      }
    }

    sending = false;
  };

  const unsubscribe = store.subscribe(flush);

  flush();

  return () => {
    stopped = true;
    clearTimeout(retryTimer);
    unsubscribe();
  };
};

export { reportActivePage };
