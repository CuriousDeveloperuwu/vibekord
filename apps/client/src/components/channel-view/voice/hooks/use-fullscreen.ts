import { isElement } from '@/helpers/owner-window';
import { usePortalContainer } from '@sharkord/ui';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject
} from 'react';

const IDLE_TIMEOUT = 3000;

export const useFullscreenElement = (doc: Document | undefined) => {
  const subscribe = useCallback(
    (onChange: () => void) => {
      doc?.addEventListener('fullscreenchange', onChange);
      return () => doc?.removeEventListener('fullscreenchange', onChange);
    },
    [doc]
  );
  const getElement = useCallback(
    () => (doc?.fullscreenElement ?? undefined) as HTMLElement | undefined,
    [doc]
  );

  return useSyncExternalStore(subscribe, getElement, () => undefined);
};

// the document this is rendered into, the voice popout has its own
const useCurrentDocument = () => {
  const portalContainer = usePortalContainer();

  return portalContainer?.ownerDocument ?? document;
};

export const useFullscreenPortalContainer = () =>
  useFullscreenElement(useCurrentDocument());

export const useFullscreen = (containerRef: RefObject<HTMLElement | null>) => {
  const doc = useCurrentDocument();
  const [fullscreenElement, setFullscreenElement] = useState<HTMLElement>();
  const [isOverlayVisible, setIsOverlayVisible] = useState(true);
  const [isInFullscreenStack, setIsInFullscreenStack] = useState(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  // iPhones only allow videos in fullscreen, the container covers the page there instead
  const [isExpanded, setIsExpanded] = useState(false);
  const isFullscreen = !!fullscreenElement;

  const resetIdleTimer = useCallback(() => {
    setIsOverlayVisible(true);
    clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(
      () => setIsOverlayVisible(false),
      IDLE_TIMEOUT
    );
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const container = containerRef.current;
      // :fullscreen also matches an ancestor that is underneath a nested
      // fullscreen element. Keep that ancestor's layout stable.
      setIsInFullscreenStack(!!container?.matches(':fullscreen'));

      if (container && doc.fullscreenElement === container) {
        setFullscreenElement(container);
        resetIdleTimer();
      } else {
        setFullscreenElement(undefined);
        clearTimeout(idleTimerRef.current);
        setIsOverlayVisible(true);
      }
    };

    doc.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      doc.removeEventListener('fullscreenchange', handleFullscreenChange);
      clearTimeout(idleTimerRef.current);
    };
  }, [doc, containerRef, resetIdleTimer]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !isFullscreen) return;

    const onActivity = () => resetIdleTimer();

    el.addEventListener('mousemove', onActivity);
    el.addEventListener('touchstart', onActivity);
    el.addEventListener('pointerdown', onActivity);
    el.addEventListener('wheel', onActivity, { passive: true });
    doc.addEventListener('keydown', onActivity);

    return () => {
      el.removeEventListener('mousemove', onActivity);
      el.removeEventListener('touchstart', onActivity);
      el.removeEventListener('pointerdown', onActivity);
      el.removeEventListener('wheel', onActivity);
      doc.removeEventListener('keydown', onActivity);
    };
  }, [doc, isFullscreen, containerRef, resetIdleTimer]);

  const toggleFullscreen = useCallback(async () => {
    if (!containerRef.current) return;

    if (!doc.fullscreenEnabled) {
      setIsExpanded((expanded) => !expanded);
      return;
    }

    try {
      if (doc.fullscreenElement === containerRef.current) {
        await doc.exitFullscreen();
      } else {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // a picture-in-picture window cannot go fullscreen, the grid fills it instead
      if (doc !== document) {
        setIsExpanded((expanded) => !expanded);
        return;
      }

      console.warn('Fullscreen toggle failed');
    }
  }, [doc, containerRef]);

  useEffect(() => {
    if (!isFullscreen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        doc.fullscreenElement !== containerRef.current ||
        e.defaultPrevented ||
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (isElement(e.target) &&
          e.target.closest(
            'input, textarea, select, [contenteditable], [role="slider"], [role="menu"]'
          ))
      ) {
        return;
      }

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      }
    };

    doc.addEventListener('keydown', handleKeyDown);

    return () => {
      doc.removeEventListener('keydown', handleKeyDown);
    };
  }, [doc, isFullscreen, containerRef, toggleFullscreen]);

  const handleDoubleClick = useCallback(() => {
    toggleFullscreen();
  }, [toggleFullscreen]);

  return {
    isFullscreen,
    isExpanded,
    isInFullscreenStack: isInFullscreenStack || isExpanded,
    fullscreenElement,
    isOverlayVisible,
    toggleFullscreen,
    handleDoubleClick
  };
};
