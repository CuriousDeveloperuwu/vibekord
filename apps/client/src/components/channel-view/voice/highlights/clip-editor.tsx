import { Button, Input, Slider } from '@sharkord/ui';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  formatClipTime,
  initialTrim,
  MAX_TITLE_LENGTH,
  moveTrim
} from './clip-editor-model';
import { ThumbnailStrip } from './thumbnail-strip';
import {
  MAX_CLIP_MS,
  type TReplayRange,
  type TReplaySnapshot
} from './webm-replay';

type TProps = {
  snapshot: TReplaySnapshot;
  canShare: boolean;
  sending: boolean;
  onSave: (range: TReplayRange, title: string) => void;
  onShare: (range: TReplayRange, title: string) => void;
};

export const ClipEditor = memo(
  ({ snapshot, canShare, sending, onSave, onShare }: TProps) => {
    const { t } = useTranslation('common');
    const durationMs = Math.ceil(snapshot.durationMs / 100) * 100;
    const [trim, setTrim] = useState(() => initialTrim(durationMs));
    const [title, setTitle] = useState('');
    const [url, setUrl] = useState<string>();
    const [playing, setPlaying] = useState(false);
    const [muted, setMuted] = useState(false);
    const [position, setPosition] = useState(0);
    const [previewError, setPreviewError] = useState(false);
    const videoRef = useRef<HTMLVideoElement>(null);
    const pendingSeek = useRef<number | undefined>(undefined);
    const seekFrame = useRef<number | undefined>(undefined);
    const selected = useMemo(
      () =>
        snapshot.resolveRange({
          startMs: trim.startMs,
          endMs: Math.min(trim.endMs, snapshot.durationMs)
        }),
      [snapshot, trim]
    );

    const applySeek = useCallback(() => {
      seekFrame.current = undefined;
      const video = videoRef.current;
      const target = pendingSeek.current;
      if (!video || target === undefined || video.readyState < 1) return;
      pendingSeek.current = undefined;
      video.currentTime = Math.min(
        Math.max(0, target / 1000),
        Math.max(0, snapshot.durationMs / 1000 - 0.001)
      );
    }, [snapshot.durationMs]);

    const seek = useCallback(
      (target: number) => {
        pendingSeek.current = target;
        setPosition(target);
        if (seekFrame.current === undefined)
          seekFrame.current = requestAnimationFrame(applySeek);
      },
      [applySeek]
    );

    useEffect(() => {
      const next = URL.createObjectURL(snapshot.blob);
      setUrl(next);
      const video = videoRef.current;
      return () => {
        video?.pause();
        if (seekFrame.current !== undefined)
          cancelAnimationFrame(seekFrame.current);
        seekFrame.current = undefined;
        pendingSeek.current = undefined;
        URL.revokeObjectURL(next);
      };
    }, [snapshot]);

    const loaded = useCallback(() => {
      if (pendingSeek.current === undefined)
        seek(selected?.startMs ?? trim.startMs);
      else applySeek();
    }, [applySeek, seek, selected, trim.startMs]);

    const changeTrim = useCallback(
      (values: number[]) => {
        if (sending || values.length !== 2) return;
        const boundary = values[0] !== trim.startMs ? 'start' : 'end';
        const next = moveTrim(
          trim,
          boundary,
          values[boundary === 'start' ? 0 : 1]!,
          durationMs
        );
        const actual = snapshot.resolveRange({
          startMs: next.startMs,
          endMs: Math.min(next.endMs, snapshot.durationMs)
        });
        videoRef.current?.pause();
        setTrim(next);
        // display the frame at the handle being dragged, not an outdated exported clip.
        if (boundary === 'start') seek(actual?.startMs ?? next.startMs);
        else
          seek(
            Math.max(
              next.startMs,
              (actual?.endMs ?? Math.min(next.endMs, snapshot.durationMs)) - 100
            )
          );
      },
      [durationMs, seek, sending, snapshot, trim]
    );

    const stopAtBoundary = useCallback(() => {
      const video = videoRef.current;
      if (!video) return;
      const ms = video.currentTime * 1000;
      setPosition(ms);
      if (!video.paused && !video.seeking && selected && ms >= selected.endMs) {
        video.pause();
        video.currentTime =
          Math.min(selected.endMs, snapshot.durationMs - 1) / 1000;
      }
    }, [selected, snapshot.durationMs]);

    // timeupdate is comparatively coarse. Check decoded frames too when supported.
    useEffect(() => {
      const video = videoRef.current;
      if (!playing || !video?.requestVideoFrameCallback) return;
      let id: number | undefined;
      let cancelled = false;
      const tick = () => {
        if (cancelled) return;
        if (
          !video.paused &&
          !video.seeking &&
          selected &&
          video.currentTime * 1000 >= selected.endMs
        ) {
          stopAtBoundary();
          return;
        }
        if (!video.paused) id = video.requestVideoFrameCallback(tick);
      };
      id = video.requestVideoFrameCallback(tick);
      return () => {
        cancelled = true;
        if (id !== undefined) video.cancelVideoFrameCallback?.(id);
      };
    }, [playing, selected, stopAtBoundary]);

    const togglePlayback = useCallback(() => {
      const video = videoRef.current;
      if (!video || !selected || video.readyState < 1) return;
      if (!video.paused) {
        video.pause();
        return;
      }
      if (seekFrame.current !== undefined)
        cancelAnimationFrame(seekFrame.current);
      seekFrame.current = undefined;
      pendingSeek.current = undefined;
      const ms = video.currentTime * 1000;
      if (ms < selected.startMs || ms >= selected.endMs - 120)
        video.currentTime = selected.startMs / 1000;
      video.play().catch(() => setPreviewError(true));
    }, [selected]);

    const onPlay = useCallback(() => setPlaying(true), []);
    const onPause = useCallback(() => setPlaying(false), []);
    const onError = useCallback(() => {
      setPreviewError(true);
      setPlaying(false);
    }, []);
    const onTitle = useCallback(
      (event: ChangeEvent<HTMLInputElement>) =>
        setTitle(event.currentTarget.value),
      []
    );
    const onPosition = useCallback(
      (event: ChangeEvent<HTMLInputElement>) => {
        videoRef.current?.pause();
        seek(event.currentTarget.valueAsNumber);
      },
      [seek]
    );
    const preset = useCallback(
      (seconds: number) => {
        const next = {
          startMs: Math.max(0, durationMs - seconds * 1000),
          endMs: durationMs
        };
        setTrim(next);
        videoRef.current?.pause();
        const actual = snapshot.resolveRange({
          ...next,
          endMs: Math.min(next.endMs, snapshot.durationMs)
        });
        seek(actual?.startMs ?? next.startMs);
      },
      [durationMs, seek, snapshot]
    );
    const save = useCallback(() => {
      if (selected) onSave(selected, title);
    }, [onSave, selected, title]);
    const share = useCallback(() => {
      if (selected) onShare(selected, title);
    }, [onShare, selected, title]);
    const pos = selected
      ? Math.max(selected.startMs, Math.min(selected.endMs, position))
      : 0;
    const clipSeconds = selected
      ? (selected.endMs - selected.startMs) / 1000
      : 0;

    const percent = (ms: number) =>
      `${Math.max(0, Math.min(100, (ms / durationMs) * 100))}%`;

    return (
      <div className="mx-auto flex min-h-0 w-full max-w-[96rem] flex-1 flex-col gap-3">
        <div
          className="relative min-h-32 flex-1 overflow-hidden rounded-lg border border-border bg-black"
          data-clip-preview
        >
          <video
            ref={videoRef}
            className="absolute inset-0 block h-full w-full object-contain"
            src={url}
            muted={muted}
            playsInline
            preload="auto"
            onLoadedMetadata={loaded}
            onLoadedData={applySeek}
            onTimeUpdate={stopAtBoundary}
            onPlay={onPlay}
            onPause={onPause}
            onEnded={onPause}
            onError={onError}
          />
          {previewError && (
            <div
              role="alert"
              className="absolute inset-0 grid place-items-center bg-black/70 p-4 text-center text-destructive"
            >
              {t('highlightPreviewFailed')}
            </div>
          )}
        </div>

        {/* The entire playback, timeline and export area stays docked beneath
          the preview, regardless of the incoming video's aspect ratio. */}
        <div className="flex shrink-0 flex-col gap-3" data-clip-dock>
          <div className="flex items-center gap-3">
            <Button
              size="icon"
              variant="outline"
              disabled={!selected || !url || previewError}
              onClick={togglePlayback}
              aria-label={t(
                playing ? 'highlightPausePreview' : 'highlightPlayPreview'
              )}
              title={t(
                playing ? 'highlightPausePreview' : 'highlightPlayPreview'
              )}
            >
              {playing ? (
                <Pause className="size-4" />
              ) : (
                <Play className="size-4" />
              )}
            </Button>
            <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
              {formatClipTime(selected ? pos - selected.startMs : 0)} /{' '}
              {formatClipTime(clipSeconds * 1000)}
            </span>
            <input
              type="range"
              className="min-w-0 flex-1 accent-primary"
              aria-label={t('highlightPreviewPosition')}
              min={selected?.startMs ?? 0}
              max={selected?.endMs ?? 1}
              step={100}
              value={pos}
              disabled={!selected || previewError}
              onChange={onPosition}
            />
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setMuted((value) => !value)}
              aria-label={t(muted ? 'streamUnmute' : 'streamMute')}
              title={t(muted ? 'streamUnmute' : 'streamMute')}
            >
              {muted ? (
                <VolumeX className="size-4" />
              ) : (
                <Volume2 className="size-4" />
              )}
            </Button>
          </div>

          <div className="space-y-2 rounded-lg border bg-muted/20 p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">
                {t('highlightTrimTimeline')}
              </span>
              <div className="flex gap-1">
                {[15, 30, 60].map((seconds) => (
                  <Button
                    key={seconds}
                    size="sm"
                    variant="outline"
                    onClick={() => preset(seconds)}
                    disabled={sending || durationMs < seconds * 1000}
                    title={t('highlightLength', { seconds })}
                  >
                    {formatClipTime(seconds * 1000)}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
              {[0, 1, 2, 3, 4, 5].map((part) => (
                <span key={part}>
                  {formatClipTime((snapshot.durationMs * part) / 5)}
                </span>
              ))}
            </div>
            <div className="relative mx-2 h-16 sm:h-20" data-clip-timeline>
              <ThumbnailStrip url={url} durationMs={snapshot.durationMs} />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 left-0 rounded-l-md bg-black/60"
                style={{ width: percent(trim.startMs) }}
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 right-0 rounded-r-md bg-black/60"
                style={{ width: percent(durationMs - trim.endMs) }}
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-white shadow-sm"
                style={{ left: percent(position) }}
              />
              <Slider
                className="absolute inset-0 z-20 h-full [&_[data-slot=slider-track]]:h-full [&_[data-slot=slider-track]]:bg-transparent [&_[data-slot=slider-track]]:rounded-md [&_[data-slot=slider-range]]:bg-primary/15 [&_[data-slot=slider-range]]:border-y-2 [&_[data-slot=slider-range]]:border-primary [&_[data-slot=slider-thumb]]:h-16 [&_[data-slot=slider-thumb]]:w-4 [&_[data-slot=slider-thumb]]:rounded-sm [&_[data-slot=slider-thumb]]:border-0 [&_[data-slot=slider-thumb]]:bg-primary sm:[&_[data-slot=slider-thumb]]:h-20"
                thumbLabels={[t('highlightClipStart'), t('highlightClipEnd')]}
                min={0}
                max={durationMs}
                step={100}
                minStepsBetweenThumbs={10}
                value={[trim.startMs, trim.endMs]}
                onValueChange={changeTrim}
                disabled={sending}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm tabular-nums">
              <div className="flex flex-wrap gap-3 text-muted-foreground">
                <span>
                  {t('highlightClipStart')}:{' '}
                  <span className="text-foreground">
                    {formatClipTime(trim.startMs)}
                  </span>
                </span>
                <span>
                  {t('highlightClipEnd')}:{' '}
                  <span className="text-foreground">
                    {formatClipTime(Math.min(trim.endMs, snapshot.durationMs))}
                  </span>
                </span>
              </div>
              <span className="font-medium text-primary">
                {formatClipTime(clipSeconds * 1000)} /{' '}
                {formatClipTime(MAX_CLIP_MS)}
              </span>
            </div>
            <p
              role="status"
              className="text-xs tabular-nums text-muted-foreground"
            >
              {selected
                ? t('highlightExportRange', {
                    start: formatClipTime(selected.startMs),
                    end: formatClipTime(selected.endMs)
                  })
                : t('highlightNotReady')}
            </p>
          </div>

          <div className="flex shrink-0 flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-end">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium">
              <span className="flex justify-between">
                {t('highlightTitle')}{' '}
                <span className="text-xs text-muted-foreground tabular-nums">
                  {title.length} / {MAX_TITLE_LENGTH}
                </span>
              </span>
              <Input
                value={title}
                maxLength={MAX_TITLE_LENGTH}
                onChange={onTitle}
                placeholder={t('highlightTitlePlaceholder')}
                disabled={sending}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={!selected || sending}
                onClick={save}
              >
                {t('highlightSave')}
              </Button>
              <Button
                disabled={!selected || !canShare || sending}
                onClick={share}
              >
                {t('highlightShare')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);
ClipEditor.displayName = 'ClipEditor';
