import { useFullscreenPortalContainer } from '@/components/channel-view/voice/hooks/use-fullscreen';
import {
  useActivePluginPage,
  useActiveSidebarPluginPage,
  useSidebarPluginPages
} from '@/features/server/hooks';
import { usePluginPopouts } from '@/helpers/plugin-popouts';
import { cn } from '@/lib/utils';
import { memo, useState } from 'react';
import { FullscreenExit } from './fullscreen-exit';
import {
  getMountedPages,
  getPageKey,
  type TMountedPage
} from './mounted-pages';
import { PluginPage } from './plugin-page';
import { PopoutPlaceholder } from './popout-placeholder';

type TPluginPagesProps = {
  isExpanded: boolean;
  onCollapse: () => void;
};

type TPagesState = {
  mounted: TMountedPage[];
  openKey: string | undefined;
};

const PluginPages = memo(({ isExpanded, onCollapse }: TPluginPagesProps) => {
  const isElementFullscreen = !!useFullscreenPortalContainer();
  const allPages = useSidebarPluginPages();
  const popouts = usePluginPopouts();
  const activePage = useActivePluginPage();
  const isActivePageAvailable = !!useActiveSidebarPluginPage();
  const openKey =
    activePage && isActivePageAvailable ? getPageKey(activePage) : undefined;
  const isPoppedOut = (key: string) =>
    popouts.some((popout) => popout.key === key);
  const livePopouts = popouts.filter(({ isLive }) => isLive);
  const reloadedKeys = popouts
    .filter(({ isLive }) => !isLive)
    .map(({ key }) => key);
  // one that was loaded again in its own window must not run here as well
  const available = allPages.filter(
    (page) => !reloadedKeys.includes(getPageKey(page))
  );
  const activeKey = openKey && !isPoppedOut(openKey) ? openKey : undefined;
  const [state, setState] = useState<TPagesState>({
    mounted: [],
    openKey: undefined
  });

  const mounted = getMountedPages(
    state.mounted,
    available,
    activePage,
    state.openKey,
    livePopouts
  );

  if (mounted !== state.mounted || openKey !== state.openKey) {
    setState({ mounted, openKey });
  }

  const placeholder = openKey && !activeKey && (
    <PopoutPlaceholder popoutKey={openKey} params={activePage?.params} />
  );

  if (mounted.length === 0) return placeholder || null;

  // expanding only changes classes: a page must not remount or move in the dom
  const pages = (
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
          popout={livePopouts.find((popout) => popout.key === key)?.window}
        />
      ))}
    </div>
  );

  return (
    <>
      {placeholder}
      {pages}
    </>
  );
});

export { PluginPages };
