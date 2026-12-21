import { MAX_CLIP_MS, type TReplayRange } from './webm-replay';

export const MAX_TITLE_LENGTH = 80;
const MIN_CLIP_MS = 1000;

export const initialTrim = (durationMs: number): TReplayRange => ({
  startMs: Math.max(0, durationMs - 30_000),
  endMs: durationMs
});

// moving either handle beyond the one-minute window moves the other handle
// along with it. An old highlight remains reachable without several drags.
export const moveTrim = (
  previous: TReplayRange,
  boundary: 'start' | 'end',
  value: number,
  durationMs: number
): TReplayRange => {
  const minimum = Math.min(MIN_CLIP_MS, durationMs);
  if (!Number.isFinite(value)) return previous;
  if (boundary === 'start') {
    const startMs = Math.max(0, Math.min(durationMs - minimum, value));
    const endMs = Math.max(
      startMs + minimum,
      Math.min(startMs + MAX_CLIP_MS, previous.endMs)
    );
    return { startMs, endMs };
  }
  const endMs = Math.min(durationMs, Math.max(minimum, value));
  const startMs = Math.min(
    endMs - minimum,
    Math.max(endMs - MAX_CLIP_MS, previous.startMs)
  );
  return { startMs, endMs };
};

export const normalizeClipTitle = (title: string) => {
  // eslint-disable-next-line no-control-regex -- filenames and metadata cannot contain control characters
  const clean = title.replace(/[\x00-\x1f\x7f]/g, ' ');
  return clean.trim().slice(0, MAX_TITLE_LENGTH);
};

export const clipFilename = (title: string, timestamp: number) => {
  const safe = normalizeClipTitle(title)
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/[. ]+$/g, '');
  return `Vibekord-${safe || `highlight-${timestamp}`}.webm`;
};

export const formatClipTime = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
