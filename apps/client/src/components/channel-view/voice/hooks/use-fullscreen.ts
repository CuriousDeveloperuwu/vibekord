import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject
} from 'react';

const IDLE_TIMEOUT = 3000;

const subscribeToFullscreen = (onChange: () => void) => {
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
};

const getFullscreenPortalContainer = () => {
  const element = document.fullscreenElement;
  return element instanceof HTMLElement ? element : undefined;
};

export const useFullscreenPortalContainer = () =>
  useSyncExternalStore(
    subscribeToFullscreen,
    getFullscreenPortalContainer,
    () => undefined
  );

export const useFullscreen = (containerRef: RefObject<HTMLElement | null>) => {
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

      if (container && document.fullscreenElement === container) {
        setFullscreenElement(container);
        resetIdleTimer();
      } else {
        setFullscreenElement(undefined);
        clearTimeout(idleTimerRef.current);
        setIsOverlayVisible(true);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      clearTimeout(idleTimerRef.current);
    };
  }, [containerRef, resetIdleTimer]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !isFullscreen) return;

    const onActivity = () => resetIdleTimer();

    el.addEventListener('mousemove', onActivity);
    el.addEventListener('touchstart', onActivity);
    el.addEventListener('pointerdown', onActivity);
    el.addEventListener('wheel', onActivity, { passive: true });
    document.addEventListener('keydown', onActivity);

    return () => {
      el.removeEventListener('mousemove', onActivity);
      el.removeEventListener('touchstart', onActivity);
      el.removeEventListener('pointerdown', onActivity);
      el.removeEventListener('wheel', onActivity);
      document.removeEventListener('keydown', onActivity);
    };
  }, [isFullscreen, containerRef, resetIdleTimer]);

  const toggleFullscreen = useCallback(async () => {
    if (!containerRef.current) return;

    if (!document.fullscreenEnabled) {
      setIsExpanded((expanded) => !expanded);
      return;
    }

    try {
      if (document.fullscreenElement === containerRef.current) {
        await document.exitFullscreen();
      } else {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      console.warn('Fullscreen toggle failed');
    }
  }, [containerRef]);

  useEffect(() => {
    if (!isFullscreen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        document.fullscreenElement !== containerRef.current ||
        e.defaultPrevented ||
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target instanceof HTMLElement &&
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

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen, containerRef, toggleFullscreen]);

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
