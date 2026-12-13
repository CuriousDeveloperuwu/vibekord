import { useEffect, useState } from 'react';
import {
  getVideoFrameRate,
  readPlaybackFrames,
  type TFrameSample
} from './video-frame-rate';

type VideoStats = {
  width: number;
  height: number;
  frameRate: number;
};

const UPDATE_INTERVAL_MS = 1000;

const useVideoStats = (
  videoRef: React.RefObject<HTMLVideoElement | null>,
  enabled: boolean
) => {
  const [stats, setStats] = useState<VideoStats | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!enabled || !video) {
      setStats(null);
      return;
    }

    const doc = video.ownerDocument;
    let previous: TFrameSample | null = null;
    let source = video.srcObject;
    let callbackId: number | undefined;
    let presentedFrames: number | undefined;
    let disposed = false;
    let usingCallbacks = false;
    const canUseCallbacks =
      typeof video.requestVideoFrameCallback === 'function' &&
      typeof video.cancelVideoFrameCallback === 'function';

    const cancelCallback = () => {
      if (callbackId !== undefined) video.cancelVideoFrameCallback(callbackId);
      callbackId = undefined;
    };

    const reset = () => {
      cancelCallback();
      previous = null;
      presentedFrames = undefined;
      usingCallbacks = false;
      source = video.srcObject;
      setStats(null);
    };

    // At most one outstanding callback. The cumulative counter includes frames
    // presented between callbacks, without scheduling JS for every frame.
    const requestFrame = () => {
      if (!canUseCallbacks || callbackId !== undefined) return;
      callbackId = video.requestVideoFrameCallback((_now, metadata) => {
        callbackId = undefined;
        if (!disposed) presentedFrames = metadata.presentedFrames;
      });
    };

    const sample = () => {
      if (source !== video.srcObject) reset();
      if (
        doc.visibilityState === 'hidden' &&
        'pictureInPictureElement' in doc &&
        doc.pictureInPictureElement !== video
      ) {
        reset();
        return;
      }
      const at = performance.now();
      let current = readPlaybackFrames(video, at);
      if (!current) {
        if (!usingCallbacks) previous = null;
        usingCallbacks = true;
        if (presentedFrames !== undefined) {
          current = { total: presentedFrames, dropped: 0, at };
        }
        requestFrame();
      } else if (usingCallbacks) {
        cancelCallback();
        presentedFrames = undefined;
        previous = null;
        usingCallbacks = false;
      }

      const width = video.videoWidth;
      const height = video.videoHeight;
      const frameRate =
        previous && current ? getVideoFrameRate(previous, current) : null;
      previous = current;
      if (frameRate === null || width <= 0 || height <= 0) {
        setStats(null);
        return;
      }
      setStats((old) => {
        if (
          old?.width === width &&
          old.height === height &&
          old.frameRate === frameRate
        )
          return old;
        return { width, height, frameRate };
      });
    };

    doc.addEventListener('visibilitychange', reset);
    video.addEventListener('emptied', reset);
    sample();
    const interval = setInterval(sample, UPDATE_INTERVAL_MS);

    return () => {
      disposed = true;
      cancelCallback();
      clearInterval(interval);
      doc.removeEventListener('visibilitychange', reset);
      video.removeEventListener('emptied', reset);
    };
  }, [enabled, videoRef]);

  return enabled ? stats : null;
};

export { useVideoStats };
