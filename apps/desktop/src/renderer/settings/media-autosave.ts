// A single draft and serial write queue for the desktop shell, including when a
// settings tab unmounts while an IPC write is in flight.
import type { TGlobalMediaPreferences } from '@sharkord/shared';

type Snapshot = {
  draft: TGlobalMediaPreferences;
  pending: boolean;
  error: string | null;
};

export const createMediaAutosave = (
  initial: TGlobalMediaPreferences,
  save: (draft: TGlobalMediaPreferences) => Promise<void>
) => {
  let snapshot: Snapshot = { draft: initial, pending: false, error: null };
  let revision = 0;
  let written = 0;
  let running = false;
  const listeners = new Set<() => void>();
  const publish = (next: Snapshot) => {
    snapshot = next;
    listeners.forEach((fn) => fn());
  };
  const flush = async () => {
    if (running) return;
    running = true;
    try {
      while (written !== revision) {
        const target = revision;
        const draft = snapshot.draft;
        publish({ draft, pending: true, error: null });
        try {
          await save(draft);
          written = target;
        } catch {
          // A newer user edit can retry with the newest complete snapshot.
          if (revision !== target) continue;
          publish({
            ...snapshot,
            pending: false,
            error: 'Could not save media settings.'
          });
          return;
        }
      }
      publish({ ...snapshot, pending: false, error: null });
    } finally {
      running = false;
    }
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    update: (
      fn: (draft: TGlobalMediaPreferences) => TGlobalMediaPreferences
    ) => {
      const draft = fn(snapshot.draft);
      if (JSON.stringify(draft) === JSON.stringify(snapshot.draft)) return;
      revision++;
      publish({ draft, pending: true, error: null });
      void flush();
    },
    retry: () => {
      void flush();
    }
  };
};
