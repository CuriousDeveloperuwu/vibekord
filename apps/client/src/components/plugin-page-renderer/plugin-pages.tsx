import {
  useActivePluginPage,
  useActiveSidebarPluginPage,
  useSidebarPluginPages
} from '@/features/server/hooks';
import { PluginPageVisibleContext } from '@/features/server/plugins/page-visible-context';
import { cn } from '@/lib/utils';
import { Minimize } from 'lucide-react';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PluginPageRenderer } from '.';
import {
  getMountedPages,
  getPageKey,
  type TMountedPage
} from './mounted-pages';

type TPluginPagesProps = {
  isExpanded: boolean;
  onCollapse: () => void;
};

type TPagesState = {
  mounted: TMountedPage[];
  activeKey: string | undefined;
};

const PluginPages = memo(({ isExpanded, onCollapse }: TPluginPagesProps) => {
  const { t } = useTranslation('topbar');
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
      {isExpanded && (
        <button
          type="button"
          onClick={onCollapse}
          aria-label={t('exitFullscreen')}
          title={t('exitFullscreen')}
          className="absolute top-[max(0.25rem,env(safe-area-inset-top))] left-1/2 z-10 flex h-8 w-14 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-card/80 text-foreground opacity-60 shadow-md backdrop-blur-sm transition-opacity hover:opacity-100 focus-visible:opacity-100 pointer-coarse:h-9"
        >
          <Minimize className="size-4" />
        </button>
      )}
      {mounted.map(({ key, pluginId, pageId, params }) => (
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
      ))}
    </div>
  );
});

export { PluginPages };
