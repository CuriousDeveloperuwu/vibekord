// A failed unlink may leave the old audio route alive. Keep its ownership
// until cleanup succeeds, and never link a new route over an active one.
const createAudioLease = (onCleanupFailed: () => void) => {
  let current:
    | { owner: string; unlink: () => void; cleanupPending: boolean }
    | undefined;

  const release = (owner: string) => {
    if (!current || current.owner !== owner) return false;
    current.cleanupPending = true;
    try {
      current.unlink();
      current = undefined;
      return true;
    } catch {
      onCleanupFailed();
      return false;
    }
  };

  const acquire = (owner: string, link: () => boolean, unlink: () => void) => {
    if (current && (!current.cleanupPending || !release(current.owner))) {
      return false;
    }
    current = { owner, unlink, cleanupPending: false };
    try {
      if (link()) return true;
    } catch {
      // A partially successful link also needs cleanup.
    }
    release(owner);
    return false;
  };

  return { acquire, release };
};

export { createAudioLease };
