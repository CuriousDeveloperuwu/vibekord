import { useFullscreenPortalContainer } from '@/components/channel-view/voice/hooks/use-fullscreen';
import {
  useActivePluginPage,
  useActiveSidebarPluginPage,
  useSidebarPluginPages
} from '@/features/server/hooks';
import { cn } from '@/lib/utils';
import { memo, useState } from 'react';
import { FullscreenExit } from './fullscreen-exit';
import {
  getMountedPages,
  getPageKey,
  type TMountedPage
} from './mounted-pages';
import { PluginPage } from './plugin-page';

type TPluginPagesProps = {
  isExpanded: boolean;
  onCollapse: () => void;
};

type TPagesState = {
  mounted: TMountedPage[];
  activeKey: string | undefined;
};

const PluginPages = memo(({ isExpanded, onCollapse }: TPluginPagesProps) => {
  const isElementFullscreen = !!useFullscreenPortalContainer();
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

  if (mounted.length === 0) return null;

  // expanding only changes classes: a page must not remount or move in the dom
  return (
    <div
      data-no-swipe
      data-expanded={isExpanded || undefined}
      className={cn(
        'min-h-0 flex-1 flex-col bg-background',
        activeKey ? 'flex' : 'hidden',
        isExpanded &&
          'fixed inset-0 z-[45] pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]'
      )}
    >
      {activeKey && (isExpanded || isElementFullscreen) && (
        <FullscreenExit onExit={onCollapse} />
      )}
      {mounted.map(({ key, pluginId, pageId, params }) => (
        <PluginPage
          key={key}
          pluginId={pluginId}
          pageId={pageId}
          params={params}
          isActive={key === activeKey}
        />
      ))}
    </div>
  );
});

export { PluginPages };
