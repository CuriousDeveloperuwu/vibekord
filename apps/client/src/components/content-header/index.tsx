import { memo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useContentHeaderTargets } from './context';
import { HeaderBar } from './header-bar';

type TContentHeaderProps = {
  children?: ReactNode;
  pluginActions?: ReactNode;
  actions?: ReactNode;
};

// inside the main content area the title and actions are portaled into the one header
// the layout keeps mounted, anywhere else (thread and voice chat sidebars) it draws its own
const ContentHeader = memo(
  ({ children, pluginActions, actions }: TContentHeaderProps) => {
    const targets = useContentHeaderTargets();

    if (!targets) {
      return (
        <HeaderBar pluginActions={pluginActions} actions={actions}>
          {children}
        </HeaderBar>
      );
    }

    const {
      title,
      pluginActions: pluginActionsTarget,
      actions: actionsTarget
    } = targets;

    return (
      <>
        {title && createPortal(children, title)}
        {pluginActionsTarget &&
          createPortal(pluginActions, pluginActionsTarget)}
        {actionsTarget && createPortal(actions, actionsTarget)}
      </>
    );
  }
);

export { ContentHeader };
