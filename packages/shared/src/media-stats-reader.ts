// coalesce overlapping requests to the same live media object.
export const createMediaStatsReader = <TMedia extends object, TStats>(
  read: (media: TMedia) => Promise<TStats>,
  reuseMs = 250
) => {
  const recent = new WeakMap<
    TMedia,
    { promise: Promise<TStats>; validUntil: number }
  >();

  return (media: TMedia) => {
    const previous = recent.get(media);
    if (previous && performance.now() < previous.validUntil)
      return previous.promise;

    const entry = {
      promise: Promise.resolve().then(() => read(media)),
      validUntil: Infinity
    };
    recent.set(media, entry);
    entry.promise.then(
      () => {
        entry.validUntil = performance.now() + reuseMs;
      },
      () => {
        recent.delete(media);
      }
    );
    return entry.promise;
  };
};
