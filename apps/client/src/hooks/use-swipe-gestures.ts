import { useCallback, useRef } from 'react';

type TSwipeHandlers = {
  onSwipeRight?: () => void;
  onSwipeLeft?: () => void;
};

type TSwipeGestureHandlers = {
  onTouchStart: (e: React.TouchEvent) => void;
  onTouchMove: (e: React.TouchEvent) => void;
  onTouchEnd: () => void;
};

const SWIPE_BLOCKER = '[data-no-swipe], input, textarea, [role="slider"]';

// a sideways drag belongs to whatever already scrolls or slides that way
const isSwipeBlocked = (target: EventTarget, root: Element) => {
  // portals bubble through react, a dialog is not part of the view
  if (!(target instanceof Element) || !root.contains(target)) return true;
  if (target.closest(SWIPE_BLOCKER)) return true;

  for (
    let element: Element | null = target;
    element && element !== root;
    element = element.parentElement
  ) {
    if (
      element.scrollWidth > element.clientWidth &&
      ['auto', 'scroll'].includes(getComputedStyle(element).overflowX)
    ) {
      return true;
    }
  }

  return false;
};

const useSwipeGestures = (handlers: TSwipeHandlers): TSwipeGestureHandlers => {
  const isBlocked = useRef(false);
  const touchStartX = useRef<number>(0);
  const touchEndX = useRef<number>(0);
  const touchStartY = useRef<number>(0);
  const touchEndY = useRef<number>(0);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    isBlocked.current =
      e.touches.length > 1 || isSwipeBlocked(e.target, e.currentTarget);
    touchStartX.current = e.touches[0].clientX;
    touchEndX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    touchEndY.current = e.touches[0].clientY;
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    touchEndX.current = e.touches[0].clientX;
    touchEndY.current = e.touches[0].clientY;
  }, []);

  const handleTouchEnd = useCallback(() => {
    if (isBlocked.current) return;

    const swipeThreshold = 50; // minimum distance for swipe
    const diffX = touchEndX.current - touchStartX.current;
    const diffY = Math.abs(touchEndY.current - touchStartY.current);

    // ignore mostly vertical gestures and taps
    if (Math.abs(diffX) < swipeThreshold || Math.abs(diffX) <= diffY) {
      return;
    }

    if (diffX > 0 && handlers.onSwipeRight) {
      handlers.onSwipeRight();
    }

    if (diffX < 0 && handlers.onSwipeLeft) {
      handlers.onSwipeLeft();
    }
  }, [handlers]);

  return {
    onTouchStart: handleTouchStart,
    onTouchMove: handleTouchMove,
    onTouchEnd: handleTouchEnd
  };
};

export { useSwipeGestures };
