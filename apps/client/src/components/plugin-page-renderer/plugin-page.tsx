import { useMuteHiddenPlugins } from '@/features/app/hooks';
import { usePluginPage } from '@/features/server/plugins/hooks';
import { PluginPageVisibleContext } from '@/features/server/plugins/page-visible-context';
import { PluginPageWindowContext } from '@/features/server/plugins/page-window-context';
import { cn } from '@/lib/utils';
import { memo, useEffect, useRef } from 'react';
import { PluginPageRenderer } from '.';
import type { TMountedPage } from './mounted-pages';
import { MovableContent } from './movable-content';
import { muteMedia } from './mute-media';

type TPluginPageProps = Pick<TMountedPage, 'pluginId' | 'pageId' | 'params'> & {
  isActive: boolean;
  popout: Window | undefined;
};

const PluginPage = memo(
  ({ pluginId, pageId, params, isActive, popout }: TPluginPageProps) => {
    const ref = useRef<HTMLDivElement>(null);
    const muteHiddenPlugins = useMuteHiddenPlugins();
    const page = usePluginPage(pluginId, pageId);
    const isVisible = isActive || !!popout;
    const isMuted = !isVisible && muteHiddenPlugins;

    useEffect(() => {
      if (!isMuted || !ref.current) return;

      return muteMedia(ref.current);
    }, [isMuted]);

    const content = (
      <PluginPageRenderer pluginId={pluginId} pageId={pageId} params={params} />
    );

    return (
      <PluginPageVisibleContext.Provider value={isVisible}>
        <div
          ref={ref}
          className={cn(
            'flex-col gap-2 min-h-0 flex-1 w-full overflow-auto relative bg-background',
            isActive ? 'flex' : 'hidden'
          )}
        >
          {page?.moveLive ? (
            <PluginPageWindowContext.Provider value={popout ?? window}>
              <MovableContent popout={popout}>{content}</MovableContent>
            </PluginPageWindowContext.Provider>
          ) : (
            content
          )}
        </div>
      </PluginPageVisibleContext.Provider>
    );
  }
);

export { PluginPage };
