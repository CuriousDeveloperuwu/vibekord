import {
  useActivePluginPage,
  useActiveSidebarPluginPage,
  useSidebarPluginPages
} from '@/features/server/hooks';
import { PluginPageVisibleContext } from '@/features/server/plugins/page-visible-context';
import { cn } from '@/lib/utils';
import { memo, useState } from 'react';
import { PluginPageRenderer } from '.';
import {
  getMountedPages,
  getPageKey,
  type TMountedPage
} from './mounted-pages';

type TPagesState = {
  mounted: TMountedPage[];
  activeKey: string | undefined;
};

const PluginPages = memo(() => {
  const available = useSidebarPluginPages();
  const activePage = useActivePluginPage();
  const isActivePageAvailable = !!useActiveSidebarPluginPage();
  const activeKey =
    activePage && isActivePageAvailable ? getPageKey(activePage) : undefined;
  const [state, setState] = useState<TPagesState>({
    mounted: [],
    activeKey: undefined
  });

  const mounted = getMountedPages(
    state.mounted,
    available,
    activePage,
    state.activeKey
  );

  if (mounted !== state.mounted || activeKey !== state.activeKey) {
    setState({ mounted, activeKey });
  }

  return mounted.map(({ key, pluginId, pageId, params }) => (
    <PluginPageVisibleContext.Provider key={key} value={key === activeKey}>
      <div
        className={cn(
          'flex-col gap-2 min-h-0 flex-1 w-full overflow-auto relative bg-background',
          key === activeKey ? 'flex' : 'hidden'
        )}
      >
        <PluginPageRenderer
          pluginId={pluginId}
          pageId={pageId}
          params={params}
        />
      </div>
    </PluginPageVisibleContext.Provider>
  ));
});

export { PluginPages };
