import { recordBrowserDiagnostic } from '@/helpers/browser-diagnostics';
import { getOwnerWindow } from '@/helpers/owner-window';
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { getCrop, type TPresentationPreferences, type TSize } from './model';
import { createPresentationRenderer } from './renderer';

export const usePresentationRenderer = (
  canvasRef: RefObject<HTMLCanvasElement | null>,
  videoRef: RefObject<HTMLVideoElement | null>,
  frameRef: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  prefs: TPresentationPreferences,
  zoom: number,
  onFallback: (failed: boolean) => void,
  contentSize?: TSize | null
) => {
  const latest = useRef({ prefs, zoom, contentSize });
  const redraw = useRef<() => void>(undefined);

  useLayoutEffect(() => {
    const previous = latest.current.prefs;
    if (
      previous.ratio !== prefs.ratio ||
      previous.contentRatio !== prefs.contentRatio ||
      previous.mode !== prefs.mode ||
      latest.current.contentSize?.width !== contentSize?.width ||
      latest.current.contentSize?.height !== contentSize?.height
    ) {
      recordBrowserDiagnostic('info', 'stream presentation changed', {
        mode: prefs.mode,
        ratio: prefs.ratio,
        contentRatio: prefs.contentRatio,
        sharpness: prefs.sharpness,
        width: contentSize?.width,
        height: contentSize?.height
      });
    }
    latest.current = { prefs, zoom, contentSize };
    redraw.current?.();
  }, [prefs, zoom, contentSize]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    const frame = frameRef.current;
    onFallback(false);
    if (!enabled || !canvas || !video || !frame || prefs.mode === 'off') return;

    const doc = canvas.ownerDocument;
    const win = getOwnerWindow(canvas);
    let renderer: ReturnType<typeof createPresentationRenderer> | undefined;
    let videoCallback: number | undefined;
    let animationCallback: number | undefined;
    let redrawCallback: number | undefined;
    let failed = false;
    let disposed = false;
    let intersecting = typeof win.IntersectionObserver === 'undefined';
    let lastTime = -1;
    let lastSource: MediaProvider | null = null;
    let display = { width: frame.clientWidth, height: frame.clientHeight };
    let fullscreen = doc.fullscreenElement;

    const hide = () => {
      canvas.style.visibility = 'hidden';
    };
    const visible = () =>
      !disposed &&
      !failed &&
      intersecting &&
      doc.visibilityState !== 'hidden' &&
      (!fullscreen || fullscreen.contains(canvas)) &&
      display.width > 0 &&
      display.height > 0;

    const cancel = () => {
      if (videoCallback !== undefined)
        video.cancelVideoFrameCallback(videoCallback);
      if (animationCallback !== undefined)
        win.cancelAnimationFrame(animationCallback);
      if (redrawCallback !== undefined)
        win.cancelAnimationFrame(redrawCallback);
      videoCallback = undefined;
      animationCallback = undefined;
      redrawCallback = undefined;
    };

    const release = () => {
      cancel();
      hide();
      if (renderer) {
        recordBrowserDiagnostic('debug', 'stream enhancement stopped');
        renderer.dispose();
      }
      renderer = undefined;
      lastTime = -1;
    };

    const fail = (error?: unknown) => {
      if (disposed || failed) return;
      failed = true;
      recordBrowserDiagnostic('warn', 'stream enhancement fallback', {
        mode: latest.current.prefs.mode,
        ratio: latest.current.prefs.ratio,
        contentRatio: latest.current.prefs.contentRatio,
        sharpness: latest.current.prefs.sharpness,
        width: video.videoWidth,
        height: video.videoHeight,
        errorName: error instanceof Error ? error.name : undefined
      });
      release();
      onFallback(true);
      if (error) console.warn('Local stream enhancement unavailable', error);
    };

    const renderFrame = (newFrame = false) => {
      if (!visible()) return;
      if (
        video.readyState < 2 ||
        !video.videoWidth ||
        !video.videoHeight ||
        video.ended
      ) {
        hide();
        return;
      }
      const {
        prefs: current,
        zoom: magnification,
        contentSize
      } = latest.current;
      const crop = getCrop(
        { width: video.videoWidth, height: video.videoHeight },
        current,
        contentSize
      );
      if (!crop) return;
      try {
        if (!renderer) {
          renderer = createPresentationRenderer(canvas);
          newFrame = true;
          recordBrowserDiagnostic('info', 'stream enhancement started', {
            mode: current.mode,
            ratio: current.ratio,
            contentRatio: current.contentRatio,
            sharpness: current.sharpness,
            width: video.videoWidth,
            height: video.videoHeight
          });
        }
        renderer.render(
          video,
          crop,
          display,
          current,
          magnification,
          !!fullscreen,
          newFrame ||
            video.currentTime !== lastTime ||
            video.srcObject !== lastSource
        );
        canvas.style.visibility = 'visible';
        lastTime = video.currentTime;
        lastSource = video.srcObject;
      } catch (error) {
        fail(error);
      }
    };

    const schedule = () => {
      if (
        !visible() ||
        video.paused ||
        video.ended ||
        videoCallback !== undefined ||
        animationCallback !== undefined
      )
        return;
      if (typeof video.requestVideoFrameCallback === 'function') {
        videoCallback = video.requestVideoFrameCallback(() => {
          videoCallback = undefined;
          renderFrame(true);
          schedule();
        });
      } else {
        animationCallback = win.requestAnimationFrame(() => {
          animationCallback = undefined;
          if (video.currentTime !== lastTime || video.srcObject !== lastSource)
            renderFrame();
          schedule();
        });
      }
    };

    const refresh = () => {
      if (!visible()) {
        release();
        return;
      }
      if (redrawCallback === undefined) {
        redrawCallback = win.requestAnimationFrame(() => {
          redrawCallback = undefined;
          renderFrame();
          schedule();
        });
      }
    };
    redraw.current = refresh;

    const onReset = () => {
      hide();
      lastTime = -1;
      refresh();
    };
    const onPause = () => {
      cancel();
      // keep a paused frame only when the document and card are still visible.
      refresh();
    };
    const onLost = (event: Event) => {
      event.preventDefault();
      fail();
    };
    const onRestored = () => {
      if (disposed) return;
      failed = false;
      onFallback(false);
      refresh();
    };
    const observer =
      typeof win.IntersectionObserver === 'undefined'
        ? undefined
        : new win.IntersectionObserver(([entry]) => {
            intersecting = !!entry?.isIntersecting;
            refresh();
          });
    observer?.observe(frame);
    const refreshSize = () => {
      display = { width: frame.clientWidth, height: frame.clientHeight };
      fullscreen = doc.fullscreenElement;
      refresh();
    };
    const resize =
      typeof win.ResizeObserver === 'undefined'
        ? undefined
        : new win.ResizeObserver(refreshSize);
    resize?.observe(frame);
    doc.addEventListener('visibilitychange', refresh);
    doc.addEventListener('fullscreenchange', refreshSize);
    win.addEventListener('resize', refreshSize);
    video.addEventListener('playing', refresh);
    video.addEventListener('loadeddata', onReset);
    video.addEventListener('resize', onReset);
    video.addEventListener('emptied', onReset);
    video.addEventListener('ended', onReset);
    video.addEventListener('pause', onPause);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    refresh();

    return () => {
      disposed = true;
      redraw.current = undefined;
      release();
      observer?.disconnect();
      resize?.disconnect();
      doc.removeEventListener('visibilitychange', refresh);
      doc.removeEventListener('fullscreenchange', refreshSize);
      win.removeEventListener('resize', refreshSize);
      video.removeEventListener('playing', refresh);
      video.removeEventListener('loadeddata', onReset);
      video.removeEventListener('resize', onReset);
      video.removeEventListener('emptied', onReset);
      video.removeEventListener('ended', onReset);
      video.removeEventListener('pause', onPause);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [canvasRef, enabled, frameRef, onFallback, prefs.mode, videoRef]);
};
