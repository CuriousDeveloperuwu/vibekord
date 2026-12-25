import type WebSocket from 'ws';
import { eventBus } from './event-bus';

type TPluginPageTarget = {
  pluginId: string;
  pageId: string;
};

type TPageViewer = TPluginPageTarget & { userId: number };

// one page per connection, the one its main view shows. kept across plugin reloads, because
// a client that still shows the page has no reason to report it again
const viewers = new Map<WebSocket, TPageViewer>();

const isSamePage = (a: TPluginPageTarget, b: TPluginPageTarget) =>
  a.pluginId === b.pluginId && a.pageId === b.pageId;

const getPageViewers = (pluginId: string, pageId: string): number[] => {
  const userIds = new Set<number>();

  for (const viewer of viewers.values()) {
    if (isSamePage(viewer, { pluginId, pageId })) userIds.add(viewer.userId);
  }

  return Array.from(userIds);
};

// the events follow the user, not the connection: a second tab on the same page is not
// another opening, and closing one of the two is not a closing
const setViewedPage = (
  ws: WebSocket,
  userId: number,
  page: TPluginPageTarget | null
) => {
  const previous = viewers.get(ws);

  if (previous && page && isSamePage(previous, page)) return;

  if (previous) {
    const { pluginId, pageId } = previous;

    viewers.delete(ws);

    if (!getPageViewers(pluginId, pageId).includes(userId)) {
      eventBus.emitTo(pluginId, 'page:closed', { pageId, userId });
    }
  }

  if (!page) return;

  const { pluginId, pageId } = page;
  const isViewing = getPageViewers(pluginId, pageId).includes(userId);

  viewers.set(ws, { pluginId, pageId, userId });

  if (!isViewing) {
    eventBus.emitTo(pluginId, 'page:opened', { pageId, userId });
  }
};

export { getPageViewers, setViewedPage };
export type { TPluginPageTarget };
