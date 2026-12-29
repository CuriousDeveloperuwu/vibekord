import { useFullscreenPortalContainer } from '@/components/channel-view/voice/hooks/use-fullscreen';
import { cn } from '@/lib/utils';
import { Minimize } from 'lucide-react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

const HINT_DURATION_MS = 3000;

type TFullscreenExitProps = {
  onExit: () => void;
};

// A plugin can cover the page with an overlay of any z-index. Only the top layer of the
// browser is above that, so the button is a popover.
const FullscreenExit = memo(({ onExit }: TFullscreenExitProps) => {
  const { t } = useTranslation('topbar');
  const ref = useRef<HTMLDivElement>(null);
  const fullscreenElement = useFullscreenPortalContainer();
  const [host, setHost] = useState<HTMLElement>();
  const [isHintShown, setIsHintShown] = useState(true);

  // everything outside of a fullscreen element is inert, so the button goes into it. The
  // element of its own survives a plugin that clears what is around it.
  useEffect(() => {
    const next = document.createElement('div');
    const isElement =
      fullscreenElement && fullscreenElement !== document.documentElement;

    next.style.display = 'contents';
    (isElement ? fullscreenElement : document.body).append(next);
    setHost(next);

    return () => next.remove();
  }, [fullscreenElement]);

  useEffect(() => {
    ref.current?.showPopover?.();
  }, [host]);

  useEffect(() => {
    const timer = setTimeout(() => setIsHintShown(false), HINT_DURATION_MS);

    return () => clearTimeout(timer);
  }, []);

  const handleClick = useCallback(async () => {
    onExit();

    try {
      // each call only leaves the innermost fullscreen element
      while (document.fullscreenElement) await document.exitFullscreen();
    } catch {
      // the browser already left fullscreen
    }
  }, [onExit]);

  if (!host) return null;

  return createPortal(
    <div
      ref={ref}
      popover="manual"
      data-no-swipe
      className="group fixed inset-x-0 top-0 bottom-auto z-50 mx-auto my-0 flex h-3 w-64 justify-center overflow-visible border-0 bg-transparent p-0 pointer-coarse:w-14"
    >
      <button
        type="button"
        onClick={handleClick}
        aria-label={t('exitFullscreen')}
        className={cn(
          'mt-[max(0.25rem,env(safe-area-inset-top))] flex h-8 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-border bg-card/90 px-4 text-sm text-foreground shadow-md transition-opacity group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:h-9 pointer-coarse:opacity-70',
          isHintShown ? 'opacity-100' : 'opacity-0'
        )}
      >
        <Minimize className="size-4" />
        <span className="whitespace-nowrap pointer-coarse:hidden">
          {t('exitFullscreen')}
        </span>
      </button>
    </div>,
    host
  );
});

export { FullscreenExit };
