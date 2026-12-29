import { useFullscreenElement } from '@/components/channel-view/voice/hooks/use-fullscreen';
import { PluginPageRenderer } from '@/components/plugin-page-renderer';
import { PluginPageWindowContext } from '@/features/server/plugins/page-window-context';
import type { TPluginPopout } from '@/helpers/plugin-popouts';
import { PortalContainerProvider } from '@sharkord/ui';
import { memo } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { usePopoutComponent } from './use-popout-component';

type TPluginPopoutProps = {
  popout: TPluginPopout;
};

const PluginPopout = memo(({ popout }: TPluginPopoutProps) => {
  const { t } = useTranslation('topbar');
  const { pluginId, pageId, params, window: target } = popout;
  const { body } = target.document;
  const fullscreen = useFullscreenElement(target.document);
  const { component, isFailed } = usePopoutComponent(popout);

  return createPortal(
    <PortalContainerProvider value={fullscreen ?? body}>
      <div
        data-testid="plugin-popout"
        className="relative flex h-dvh w-full flex-col gap-2 overflow-auto bg-background text-foreground"
      >
        {component && (
          <PluginPageWindowContext.Provider value={target}>
            <PluginPageRenderer
              pluginId={pluginId}
              pageId={pageId}
              params={params}
              component={component}
            />
          </PluginPageWindowContext.Provider>
        )}
        {isFailed && (
          <p className="m-auto text-sm text-muted-foreground">
            {t('pluginPopoutFailed')}
          </p>
        )}
      </div>
    </PortalContainerProvider>,
    body
  );
});

export { PluginPopout };
