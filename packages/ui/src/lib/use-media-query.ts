import { useCallback, useSyncExternalStore } from 'react';

// the screen itself, because an open keyboard also makes a tablet window short
const PHONE =
  '((pointer: coarse) and ((max-device-width: 500px) or (max-device-height: 500px)))';

// mirrors the variants in apps/client/src/index.css. A phone stays below md when it is
// turned sideways
export const MEDIA_QUERY = {
  mobile: '(max-width: 639px)',
  md: `(min-width: 768px) and (not ${PHONE})`,
  lg: '(min-width: 1024px)',
  finePointer: '(pointer: fine)',
  coarsePointer: '(pointer: coarse)'
} as const;

export const useMediaQuery = (query: string) => {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mediaQueryList = window.matchMedia(query);

      mediaQueryList.addEventListener('change', onChange);

      return () => mediaQueryList.removeEventListener('change', onChange);
    },
    [query]
  );

  const getSnapshot = useCallback(() => {
    const mediaQueryList = window.matchMedia(query);

    return mediaQueryList.matches;
  }, [query]);

  return useSyncExternalStore(subscribe, getSnapshot);
};
