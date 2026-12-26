import { useEffect, useEffectEvent } from 'react';

type TGuard = { onBack: () => void };

const OPEN_LAYER_SELECTOR =
  ':is([role="dialog"], [role="alertdialog"], [role="menu"])[data-state="open"]';

const guards: TGuard[] = [];
let hasHistoryEntry = false;
let isSyncScheduled = false;

// One extra history entry is enough for any number of guards
const syncHistory = () => {
  isSyncScheduled = false;

  if (guards.length > 0 && !hasHistoryEntry) {
    hasHistoryEntry = true;
    window.history.pushState({ backGuard: true }, '');
  } else if (guards.length === 0 && hasHistoryEntry) {
    hasHistoryEntry = false;
    window.history.back();
  }
};

// Waits for a view that replaces another one, so the entry is not renewed
const scheduleSync = () => {
  if (isSyncScheduled) return;

  isSyncScheduled = true;
  setTimeout(syncHistory);
};

const handlePopState = () => {
  if (!hasHistoryEntry) return;

  hasHistoryEntry = false;

  const layer = document.querySelector(OPEN_LAYER_SELECTOR);

  if (layer) {
    layer.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true
      })
    );
  } else {
    guards.at(-1)?.onBack();
  }

  scheduleSync();
};

// Lets the back button of a phone leave the current view instead of the page
export const useBackGuard = (isActive: boolean, onBack: () => void) => {
  const handleBack = useEffectEvent(onBack);

  useEffect(() => {
    if (!isActive) return;

    const guard = { onBack: () => handleBack() };

    if (guards.length === 0) {
      window.addEventListener('popstate', handlePopState);
    }

    guards.push(guard);
    scheduleSync();

    return () => {
      guards.splice(guards.indexOf(guard), 1);
      scheduleSync();
    };
  }, [isActive]);
};
