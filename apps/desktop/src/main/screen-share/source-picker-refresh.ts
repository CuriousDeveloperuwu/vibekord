import type { DesktopCapturerSource } from 'electron';

// Keep source discovery responsive without capturing every window or compiling
// the Windows native enumeration script on every 1.5-second picker tick.
const EXPENSIVE_REFRESH_MS = 6000;

const createSourcePickerRefresh = <T>(
  getSources: (withThumbnails: boolean) => Promise<DesktopCapturerSource[]>,
  getNative: () => Promise<T[]>,
  now = () => performance.now(),
  interval = EXPENSIVE_REFRESH_MS
) => {
  let previous = new Map<string, DesktopCapturerSource>();
  let native: T[] = [];
  let thumbnailsAt = -Infinity;
  let nativeAt = -Infinity;
  let nativePending = false;

  return async () => {
    const withThumbnails = now() >= thumbnailsAt;
    if (!nativePending && now() >= nativeAt) {
      nativePending = true;
      // Do not block ordinary window discovery on a PowerShell process.
      void Promise.resolve()
        .then(getNative)
        .then((windows) => {
          native = windows;
        })
        .catch(() => {
          native = [];
        })
        .finally(() => {
          nativePending = false;
          nativeAt = now() + interval;
        });
    }
    const sources = await getSources(withThumbnails);
    const current = sources.map((source) => {
      const old = previous.get(source.id);
      if (
        !withThumbnails &&
        old &&
        old.name === source.name &&
        old.display_id === source.display_id
      )
        return { ...source, thumbnail: old.thumbnail };
      return source;
    });
    previous = new Map(current.map((source) => [source.id, source]));
    if (withThumbnails) thumbnailsAt = now() + interval;
    return { sources: current, native };
  };
};

export { createSourcePickerRefresh };
