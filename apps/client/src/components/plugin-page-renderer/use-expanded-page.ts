import { useCallback, useEffect, useState } from 'react';

// Expands a page over the whole app. The browser goes fullscreen as a whole where it can,
// so dialogs of the page stay visible. iPhones cannot and only hide the app around it.
const useExpandedPage = (pageKey: string | undefined) => {
  const [expandedKey, setExpandedKey] = useState<string>();
  const isExpanded = !!pageKey && expandedKey === pageKey;

  if (expandedKey && !isExpanded) setExpandedKey(undefined);

  const expand = useCallback(() => {
    setExpandedKey(pageKey);
    document.documentElement.requestFullscreen?.().catch(() => {});
  }, [pageKey]);

  const collapse = useCallback(() => setExpandedKey(undefined), []);

  useEffect(() => {
    if (!isExpanded) return;

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) collapse();
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);

      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [isExpanded, collapse]);

  return { isExpanded, expand, collapse };
};

export { useExpandedPage };
