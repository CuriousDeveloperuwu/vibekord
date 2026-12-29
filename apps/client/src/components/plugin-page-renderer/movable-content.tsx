import { useFullscreenElement } from '@/components/channel-view/voice/hooks/use-fullscreen';
import { PortalContainerProvider, usePortalContainer } from '@sharkord/ui';
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createMovableElement } from './movable-element';

type TMovableContentProps = {
  /** the window it is shown in, without one it is where it is rendered */
  popout: Window | undefined;
  children: ReactNode;
};

// The content is drawn into an element of its own. Moving that to another document leaves
// react and with it the state of the content alone.
const MovableContent = memo(({ popout, children }: TMovableContentProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const [{ element: host, moveTo }] = useState(createMovableElement);
  const outerContainer = usePortalContainer();
  const fullscreen = useFullscreenElement(popout?.document);
  const container = popout
    ? (fullscreen ?? popout.document.body)
    : outerContainer;

  useLayoutEffect(() => {
    const parent = popout ? popout.document.body : ref.current;

    host.className = popout
      ? 'relative flex h-dvh w-full flex-col gap-2 overflow-auto bg-background text-foreground'
      : 'relative flex min-h-0 w-full flex-1 flex-col gap-2 overflow-auto';

    if (parent) moveTo(parent);
  }, [host, moveTo, popout]);

  useLayoutEffect(() => () => host.remove(), [host]);

  return (
    <div ref={ref} className="contents">
      {createPortal(
        <PortalContainerProvider value={container}>
          {children}
        </PortalContainerProvider>,
        host
      )}
    </div>
  );
});

export { MovableContent };
