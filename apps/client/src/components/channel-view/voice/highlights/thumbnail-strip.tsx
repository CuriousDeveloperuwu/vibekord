import { memo, useEffect, useState } from 'react';

const THUMBNAIL_COUNT = 12;
const THUMBNAIL_WIDTH = 160;
const THUMBNAIL_HEIGHT = 90;

// Only when the editor is open: sample one seekable snapshot with one temporary
// decoder, sequentially. There is no continuous thumbnail or video encoder.
const waitForMedia = (
  video: HTMLVideoElement,
  event: 'loadedmetadata' | 'seeked',
  signal: AbortSignal,
  action: () => void
) =>
  new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(event, done);
      video.removeEventListener('error', failed);
      signal.removeEventListener('abort', failed);
    };
    const done = () => {
      cleanup();
      resolve();
    };
    const failed = () => {
      cleanup();
      reject(new Error('Thumbnail unavailable'));
    };
    const timer = setTimeout(failed, 3000);
    if (signal.aborted) {
      failed();
      return;
    }
    video.addEventListener(event, done, { once: true });
    video.addEventListener('error', failed, { once: true });
    signal.addEventListener('abort', failed, { once: true });
    try {
      action();
    } catch {
      failed();
    }
  });

type TThumbnailStripProps = { url: string | undefined; durationMs: number };

export const ThumbnailStrip = memo(
  ({ url, durationMs }: TThumbnailStripProps) => {
    const [images, setImages] = useState<string[]>([]);

    useEffect(() => {
      if (!url || durationMs <= 0) return;
      const controller = new AbortController();
      const { signal } = controller;
      const video = document.createElement('video');
      video.muted = true;
      video.preload = 'metadata';
      video.playsInline = true;
      const canvas = document.createElement('canvas');
      canvas.width = THUMBNAIL_WIDTH;
      canvas.height = THUMBNAIL_HEIGHT;
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) return;
      setImages([]);

      const generate = async () => {
        await waitForMedia(video, 'loadedmetadata', signal, () => {
          video.src = url;
        });
        const available = Math.min(durationMs / 1000, video.duration);
        if (!Number.isFinite(available) || available <= 0) return;
        for (let index = 0; index < THUMBNAIL_COUNT; index++) {
          if (signal.aborted) return;
          const time = Math.min(
            available - 0.01,
            (available * (index + 0.5)) / THUMBNAIL_COUNT
          );
          if (!video.videoWidth || !video.videoHeight || time < 0) break;
          await waitForMedia(video, 'seeked', signal, () => {
            video.currentTime = time;
          });
          if (signal.aborted || video.readyState < 2) return;
          const scale = Math.min(
            THUMBNAIL_WIDTH / video.videoWidth,
            THUMBNAIL_HEIGHT / video.videoHeight
          );
          const width = video.videoWidth * scale;
          const height = video.videoHeight * scale;
          context.fillStyle = '#000';
          context.fillRect(0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);
          context.drawImage(
            video,
            (THUMBNAIL_WIDTH - width) / 2,
            (THUMBNAIL_HEIGHT - height) / 2,
            width,
            height
          );
          const image = canvas.toDataURL('image/jpeg', 0.65);
          if (!signal.aborted) setImages((previous) => [...previous, image]);
        }
      };
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        video.pause();
        video.removeAttribute('src');
        video.load();
        canvas.width = canvas.height = 0;
      };
      void generate()
        .catch(() => {
          // A filmstrip failure must not block playing, trimming or exporting.
        })
        .finally(release);
      return () => {
        controller.abort();
        release();
      };
    }, [url, durationMs]);

    return (
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 flex overflow-hidden rounded-md bg-muted"
      >
        {Array.from({ length: THUMBNAIL_COUNT }, (_, index) => (
          <div
            key={index}
            className="min-w-0 flex-1 border-r border-black/30 bg-muted-foreground/10"
          >
            {images[index] && (
              <img
                src={images[index]}
                alt=""
                className="size-full object-cover"
                draggable={false}
              />
            )}
          </div>
        ))}
      </div>
    );
  }
);
ThumbnailStrip.displayName = 'ThumbnailStrip';
