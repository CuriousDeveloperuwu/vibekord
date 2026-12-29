import { useCan, useHiddenPluginComponents } from '@/features/server/hooks';
import { usePluginPage } from '@/features/server/plugins/hooks';
import {
  Permission,
  PLUGIN_PAGES_CAPABILITY,
  type TPluginPageParams
} from '@sharkord/shared';
import { memo, type ComponentType } from 'react';
import { PluginComponentFrame } from '../plugin-slot-renderer/plugin-component-frame';

type TPluginPageRendererProps = {
  pluginId: string;
  pageId: string;
  params?: TPluginPageParams;
  /** the same page, loaded inside another window */
  component?: ComponentType<{ params: TPluginPageParams }>;
};

const NO_PARAMS: TPluginPageParams = {};

const PluginPageRenderer = memo(
  ({
    pluginId,
    pageId,
    params = NO_PARAMS,
    component
  }: TPluginPageRendererProps) => {
    const page = usePluginPage(pluginId, pageId);
    const hiddenComponents = useHiddenPluginComponents();
    const can = useCan();

    const isHidden = hiddenComponents.includes(
      `${pluginId}:${PLUGIN_PAGES_CAPABILITY}`
    );

    if (!page || isHidden || !can(Permission.USE_PLUGINS)) return null;

    const Component = component ?? page.component;

    return (
      <PluginComponentFrame pluginId={pluginId} slotId={`page:${pageId}`}>
        <Component params={params} />
      </PluginComponentFrame>
    );
  }
);

export { PluginPageRenderer };
