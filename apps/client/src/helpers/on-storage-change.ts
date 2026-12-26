import type { LocalStorageKey } from './storage';

// Runs when another tab or the desktop app changed one of these settings.
const onStorageChange = (keys: LocalStorageKey[], listener: () => void) => {
  if (typeof window === 'undefined') return () => {};

  const handler = ({ key }: StorageEvent) => {
    if (key === null || keys.some((candidate) => candidate === key)) listener();
  };

  window.addEventListener('storage', handler);

  return () => window.removeEventListener('storage', handler);
};

export { onStorageChange };
