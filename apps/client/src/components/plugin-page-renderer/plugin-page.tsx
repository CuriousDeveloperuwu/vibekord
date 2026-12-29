import { useMuteHiddenPlugins } from '@/features/app/hooks';
import { PluginPageVisibleContext } from '@/features/server/plugins/page-visible-context';
import { cn } from '@/lib/utils';
import { memo, useEffect, useRef } from 'react';
import { PluginPageRenderer } from '.';
import type { TMountedPage } from './mounted-pages';
import { muteMedia } from './mute-media';

type TPluginPageProps = Pick<TMountedPage, 'pluginId' | 'pageId' | 'params'> & {
  isActive: boolean;
};

const PluginPage = memo(
  ({ pluginId, pageId, params, isActive }: TPluginPageProps) => {
    const ref = useRef<HTMLDivElement>(null);
    const muteHiddenPlugins = useMuteHiddenPlugins();
    const isMuted = !isActive && muteHiddenPlugins;

    useEffect(() => {
      if (!isMuted || !ref.current) return;

      return muteMedia(ref.current);
    }, [isMuted]);

    return (
      <PluginPageVisibleContext.Provider value={isActive}>
        <div
          ref={ref}
          className={cn(
            'flex-col gap-2 min-h-0 flex-1 w-full overflow-auto relative bg-background',
            isActive ? 'flex' : 'hidden'
          )}
        >
          <PluginPageRenderer
            pluginId={pluginId}
            pageId={pageId}
            params={params}
          />
        </div>
      </PluginPageVisibleContext.Provider>
    );
  }
);

export { PluginPage };
