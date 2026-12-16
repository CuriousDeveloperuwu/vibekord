import {
  memo,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject
} from 'react';
import {
  fitInside,
  getCrop,
  type TPresentationPreferences,
  type TSize
} from './model';
import { usePresentationRenderer } from './use-renderer';

type TStreamPresentationProps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  prefs: TPresentationPreferences;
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
    const needsFraming = useCanvas || prefs.ratio !== 'original';

    useLayoutEffect(() => {
      if (!needsFraming) return;
      const video = videoRef.current;
      const container = containerRef.current;
      if (!video || !container) return;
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
        typeof ResizeObserver === 'undefined'
          ? undefined
          : new ResizeObserver(measureBounds);
      observer?.observe(container);
      window.addEventListener('resize', measureBounds);
      return () => {
        observer?.disconnect();
        window.removeEventListener('resize', measureBounds);
        video.removeEventListener('loadedmetadata', measureVideo);
        video.removeEventListener('resize', measureVideo);
        video.removeEventListener('emptied', measureVideo);
      };
    }, [needsFraming, videoRef]);

    const crop = getCrop(source, prefs);
    const frameStyle: CSSProperties = { width: '100%', height: '100%' };
    const videoStyle: CSSProperties = {};
    if (crop && needsFraming && bounds.width > 0 && bounds.height > 0) {
      Object.assign(frameStyle, fitInside(crop, bounds));
      Object.assign(videoStyle, {
        width: `${(100 * source.width) / crop.width}%`,
        height: `${(100 * source.height) / crop.height}%`,
        left: `${(-100 * crop.left) / crop.width}%`,
        top: `${(-100 * crop.top) / crop.height}%`,
        objectFit: 'fill'
      });
    }

    usePresentationRenderer(
      canvasRef,
      videoRef,
      frameRef,
      useCanvas,
      prefs,
      zoom,
      onFallback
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
          className="relative overflow-hidden"
          style={frameStyle}
        >
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="absolute inset-0 size-full object-contain bg-black"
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
