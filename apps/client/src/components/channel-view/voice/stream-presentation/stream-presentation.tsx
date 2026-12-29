import { getOwnerWindow } from '@/helpers/owner-window';
import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject
} from 'react';
import {
  getCrop,
  getCropLayout,
  isTargetCropActive,
  type TPresentationPreferences,
  type TSize
} from './model';
import { usePresentationRenderer } from './use-renderer';

type TStreamPresentationProps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  prefs: TPresentationPreferences;
  contentSize?: TSize | null;
  onCropActive?: (active: boolean) => void;
  processingEnabled: boolean;
  onFallback: (failed: boolean) => void;
  zoom: number;
  position: { x: number; y: number };
  isDragging: boolean;
};

export const StreamPresentation = memo(
  ({
    videoRef,
    prefs,
    contentSize,
    onCropActive,
    processingEnabled,
    onFallback,
    zoom,
    position,
    isDragging
  }: TStreamPresentationProps) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const frameRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [source, setSource] = useState<TSize>({ width: 0, height: 0 });
    const [bounds, setBounds] = useState<TSize>({ width: 0, height: 0 });
    const useCanvas = processingEnabled && prefs.mode !== 'off';
    const needsFraming =
      useCanvas ||
      !!contentSize ||
      prefs.ratio !== 'original' ||
      prefs.contentRatio !== 'original';

    useLayoutEffect(() => {
      if (!needsFraming) return;
      const video = videoRef.current;
      const container = containerRef.current;
      if (!video || !container) return;
      const win = getOwnerWindow(container);
      const measureVideo = () => {
        setSource({ width: video.videoWidth, height: video.videoHeight });
      };
      const measureBounds = () => {
        setBounds({
          width: container.clientWidth,
          height: container.clientHeight
        });
      };
      measureVideo();
      measureBounds();
      video.addEventListener('loadedmetadata', measureVideo);
      video.addEventListener('resize', measureVideo);
      video.addEventListener('emptied', measureVideo);
      const observer =
        typeof win.ResizeObserver === 'undefined'
          ? undefined
          : new win.ResizeObserver(measureBounds);
      observer?.observe(container);
      win.addEventListener('resize', measureBounds);
      return () => {
        observer?.disconnect();
        win.removeEventListener('resize', measureBounds);
        video.removeEventListener('loadedmetadata', measureVideo);
        video.removeEventListener('resize', measureVideo);
        video.removeEventListener('emptied', measureVideo);
      };
    }, [needsFraming, videoRef]);

    const crop = getCrop(source, prefs, contentSize);
    const cropActive = isTargetCropActive(source, prefs, contentSize);
    useEffect(() => {
      onCropActive?.(cropActive);
    }, [cropActive, onCropActive]);
    const frameStyle: CSSProperties = { width: '100%', height: '100%' };
    const videoStyle: CSSProperties = {};
    if (crop && needsFraming && bounds.width > 0 && bounds.height > 0) {
      const layout = getCropLayout(source, crop, bounds);
      Object.assign(frameStyle, layout.frame);
      Object.assign(videoStyle, layout.video, {
        // tailwind's default video max-width would shrink the enlarged frame.
        maxWidth: 'none',
        maxHeight: 'none'
      });
    }

    usePresentationRenderer(
      canvasRef,
      videoRef,
      frameRef,
      useCanvas,
      prefs,
      zoom,
      onFallback,
      contentSize
    );

    return (
      <div
        ref={containerRef}
        className="absolute inset-0 flex items-center justify-center bg-black"
        style={{
          transform: `scale(${zoom}) translate(${position.x / zoom}px, ${position.y / zoom}px)`,
          transition: isDragging ? 'none' : 'transform 0.1s ease-out'
        }}
      >
        <div
          ref={frameRef}
          className="relative flex-none overflow-hidden"
          style={frameStyle}
        >
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="absolute left-0 top-0 size-full object-contain bg-black"
            style={videoStyle}
          />
          {useCanvas && (
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 size-full"
              style={{ visibility: 'hidden' }}
            />
          )}
        </div>
      </div>
    );
  }
);
