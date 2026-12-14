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
  enabled: boolean,
  preferPresentedFrames = false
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
      const at = performance.now();
      // native OBS preview tracks are generated locally from decoded frames.
      // use the compositor counter even when playback quality reports zero.
      let current =
        preferPresentedFrames && canUseCallbacks
          ? null
          : readPlaybackFrames(video, at);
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

    let interval: ReturnType<typeof setInterval> | undefined;
    const syncSampling = () => {
      const visible =
        doc.visibilityState !== 'hidden' ||
        doc.pictureInPictureElement === video;

      if (visible && interval === undefined) {
        sample();
        interval = setInterval(sample, UPDATE_INTERVAL_MS);
      } else if (!visible && interval !== undefined) {
        clearInterval(interval);
        interval = undefined;
        reset();
      }
    };

    doc.addEventListener('visibilitychange', syncSampling);
    video.addEventListener('enterpictureinpicture', syncSampling);
    video.addEventListener('leavepictureinpicture', syncSampling);
    video.addEventListener('emptied', reset);
    syncSampling();

    return () => {
      disposed = true;
      cancelCallback();
      clearInterval(interval);
      doc.removeEventListener('visibilitychange', syncSampling);
      video.removeEventListener('enterpictureinpicture', syncSampling);
      video.removeEventListener('leavepictureinpicture', syncSampling);
      video.removeEventListener('emptied', reset);
    };
  }, [enabled, preferPresentedFrames, videoRef]);

  return enabled ? stats : null;
};

export { useVideoStats };
