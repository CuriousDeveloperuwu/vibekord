import type { TSidebarPluginPage } from '@/features/server/selectors';
import type { TActivePluginPage } from '@/features/server/types';

type TMountedPage = TActivePluginPage & {
  key: string;
  // counts up with every opening, so the lowest one was left longest ago
  openedAt: number;
};

const MAX_HIDDEN_PAGES = 4;

const getPageKey = ({
  pluginId,
  pageId
}: Pick<TActivePluginPage, 'pluginId' | 'pageId'>) => `${pluginId}:${pageId}`;

// the order never changes while a page stays mounted: react would move its dom node, and
// an iframe inside reloads when that happens
const getMountedPages = (
  mounted: TMountedPage[],
  available: TSidebarPluginPage[],
  active: TActivePluginPage | undefined,
  previousKey: string | undefined,
  // moved to a window of its own while running, stays until that is closed
  live: TActivePluginPage[] = []
): TMountedPage[] => {
  const keepAliveByKey = new Map(
    available.map((page) => [getPageKey(page), !!page.keepAlive])
  );

  const activeKey = active && getPageKey(active);
  const isActiveAvailable = !!activeKey && keepAliveByKey.has(activeKey);

  const liveKeys = new Set(
    live.map(getPageKey).filter((key) => keepAliveByKey.has(key))
  );

  let next = mounted.filter(
    ({ key }) =>
      key === activeKey || keepAliveByKey.get(key) || liveKeys.has(key)
  );

  if (!isActiveAvailable) next = next.filter(({ key }) => key !== activeKey);

  if (active && isActiveAvailable) {
    const openedAt = Math.max(0, ...mounted.map((page) => page.openedAt)) + 1;
    const current = next.find(({ key }) => key === activeKey);

    if (!current) {
      next.push({ ...active, key: activeKey, openedAt });
    } else if (previousKey !== activeKey || current.params !== active.params) {
      next = next.map((page) =>
        page === current ? { ...page, params: active.params, openedAt } : page
      );
    }
  }

  // gone for a moment while the plugin was reloaded, its window is still open
  for (const page of live) {
    const key = getPageKey(page);

    if (!liveKeys.has(key) || next.some((entry) => entry.key === key)) continue;

    const { pluginId, pageId, params } = page;

    next.push({ pluginId, pageId, params, key, openedAt: 0 });
  }

  const hidden = next
    .filter(({ key }) => key !== activeKey && !liveKeys.has(key))
    .sort((a, b) => b.openedAt - a.openedAt);
  const dropped = new Set(hidden.slice(MAX_HIDDEN_PAGES));

  next = next.filter((page) => !dropped.has(page));

  const isUnchanged =
    next.length === mounted.length &&
    next.every((page, index) => page === mounted[index]);

  return isUnchanged ? mounted : next;
};

export { getMountedPages, getPageKey, MAX_HIDDEN_PAGES };
export type { TMountedPage };
