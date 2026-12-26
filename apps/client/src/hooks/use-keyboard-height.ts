import { useEffect } from 'react';

const MIN_KEYBOARD_HEIGHT = 100;
const APP_HEIGHT = '--app-height';

// Safari draws the keyboard over the page and scrolls the composer out of its layout.
// Other browsers resize the page themselves, see the viewport in index.html.
const useKeyboardHeight = () => {
  useEffect(() => {
    const viewport = window.visualViewport;

    if (!viewport) return;

    const { style } = document.documentElement;

    const update = () => {
      const isKeyboardOpen =
        viewport.scale === 1 &&
        window.innerHeight - viewport.height > MIN_KEYBOARD_HEIGHT;

      if (!isKeyboardOpen) {
        style.removeProperty(APP_HEIGHT);
        return;
      }

      style.setProperty(APP_HEIGHT, `${viewport.height}px`);
      window.scrollTo(0, 0);
    };

    viewport.addEventListener('resize', update);

    return () => {
      viewport.removeEventListener('resize', update);
      style.removeProperty(APP_HEIGHT);
    };
  }, []);
};

export { useKeyboardHeight };
