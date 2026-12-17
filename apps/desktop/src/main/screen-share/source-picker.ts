import type { DesktopCapturerSource, WebContents } from 'electron';
import { IpcChannel } from '../../shared/constants';
import type { TPickableSource } from '../../shared/types';

const JPEG_QUALITY = 70;
const REFRESH_MS = 1500;

type TPendingPick = {
  requestId: number;
  sourceIds: Set<string>;
  resolve: (sourceId: string | null) => void;
  refreshTimer?: ReturnType<typeof setTimeout>;
};

const toPickableSource = (source: DesktopCapturerSource): TPickableSource => {
  let thumbnail = '';
  if (!source.thumbnail.isEmpty()) {
    const jpeg = source.thumbnail.toJPEG(JPEG_QUALITY);
    thumbnail = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  }

  return {
    id: source.id,
    name: source.name,
    kind: source.id.startsWith('screen:') ? 'screen' : 'window',
    thumbnail
  };
};

const createSourcePicker = (
  shellContents: WebContents,
  setOpen: (open: boolean) => void,
  refreshMs = REFRESH_MS
) => {
  let pending: TPendingPick | null = null;
  let nextRequestId = 0;

  const finish = (sourceId: string | null) => {
    if (!pending) {
      return;
    }

    const { resolve, refreshTimer } = pending;
    clearTimeout(refreshTimer);

    pending = null;
    setOpen(false);
    resolve(sourceId);
  };

  const pickSources = (
    sources: TPickableSource[],
    audio = false,
    signal?: AbortSignal,
    refresh?: () => Promise<TPickableSource[]>
  ) =>
    new Promise<string | null>((resolve) => {
      if (signal?.aborted) {
        resolve(null);
        return;
      }
      finish(null);

      nextRequestId += 1;

      const requestId = nextRequestId;

      pending = {
        requestId,
        sourceIds: new Set(sources.map(({ id }) => id)),
        resolve: (sourceId) => {
          signal?.removeEventListener('abort', abort);
          resolve(sourceId);
        }
      };
      const abort = () => {
        if (pending?.requestId === requestId) finish(null);
      };
      signal?.addEventListener('abort', abort, { once: true });

      const publish = (next: TPickableSource[]) => {
        shellContents.send(IpcChannel.SOURCE_PICK_REQUESTED, {
          requestId,
          sources: next,
          ...(audio ? { audio: true } : {})
        });
      };
      const refreshSources = async () => {
        if (!refresh || pending?.requestId !== requestId || signal?.aborted)
          return;
        try {
          const next = await refresh();
          // Ignore refreshes completed after selection, cancellation or another picker.
          if (pending?.requestId !== requestId || signal?.aborted) return;
          pending.sourceIds = new Set(next.map(({ id }) => id));
          publish(next);
        } catch {
          // A transient enumeration failure keeps the last approved list.
        } finally {
          if (pending?.requestId === requestId && !signal?.aborted) {
            pending.refreshTimer = setTimeout(refreshSources, refreshMs);
            pending.refreshTimer.unref();
          }
        }
      };
      setOpen(true);
      publish(sources);
      if (refresh && pending?.requestId === requestId) {
        pending.refreshTimer = setTimeout(refreshSources, refreshMs);
        pending.refreshTimer.unref();
      }
    });

  const pick = (
    sources: DesktopCapturerSource[],
    signal?: AbortSignal,
    refresh?: () => Promise<DesktopCapturerSource[]>
  ) => {
    const refreshPickable = refresh
      ? async () => (await refresh()).map(toPickableSource)
      : undefined;
    return pickSources(
      sources.map(toPickableSource),
      false,
      signal,
      refreshPickable
    );
  };

  const pickAudio = (sources: TPickableSource[]) => pickSources(sources, true);

  const answer = (requestId: number, sourceId: string | null) => {
    if (!pending || pending.requestId !== requestId) {
      return;
    }

    const isOffered = sourceId !== null && pending.sourceIds.has(sourceId);

    finish(isOffered ? sourceId : null);
  };

  const cancel = () => {
    finish(null);
  };

  return { pick, pickAudio, answer, cancel };
};

type TSourcePicker = ReturnType<typeof createSourcePicker>;

export { createSourcePicker };
export type { TSourcePicker };
