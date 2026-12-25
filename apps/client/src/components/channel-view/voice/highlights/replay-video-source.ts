const MAX_WIDTH = 1920;
const MAX_HEIGHT = 1080;
const MAX_FPS = 60;

type TReplayVideoSource = { track: MediaStreamTrack; stop: () => void };

type TTrackProcessor = { readable: ReadableStream<VideoFrame> };
type TTrackGenerator = MediaStreamTrack & {
  writable: WritableStream<VideoFrame>;
};
type TBreakoutBoxWindow = Window & {
  MediaStreamTrackProcessor?: new (init: {
    track: MediaStreamTrack;
    maxBufferSize?: number;
  }) => TTrackProcessor;
  MediaStreamTrackGenerator?: new (init: { kind: 'video' }) => TTrackGenerator;
};

const fitReplaySize = (width: number, height: number) => {
  const scale = Math.min(1, MAX_WIDTH / width, MAX_HEIGHT / height);
  const even = (value: number) =>
    Math.max(2, Math.floor((value * scale) / 2) * 2);

  return { width: even(width), height: even(height) };
};

// Limits high refresh rate streams without dropping frames that merely jitter.
const createFramePacer = (maxFps = MAX_FPS) => {
  const interval = 1_000_000 / maxFps;
  let due = -Infinity;

  return (timestampUs: number) => {
    // a restarted source may begin a new timeline
    if (due - timestampUs > 1_000_000) due = -Infinity;
    if (timestampUs < due - interval / 4) return false;
    due = Math.max(due + interval, timestampUs + interval / 2);
    return true;
  };
};

// Decoded frames go straight to the recorder. Reading them back from a canvas
// costs about as much as encoding them.
const createDirectSource = (
  input: MediaStreamTrack
): TReplayVideoSource | undefined => {
  const { MediaStreamTrackProcessor, MediaStreamTrackGenerator } =
    window as TBreakoutBoxWindow;

  if (
    !MediaStreamTrackProcessor ||
    !MediaStreamTrackGenerator ||
    typeof OffscreenCanvas === 'undefined'
  )
    return;

  const source = input.clone();
  const generator = new MediaStreamTrackGenerator({ kind: 'video' });
  const abort = new AbortController();
  const isDue = createFramePacer();
  let canvas: OffscreenCanvas | undefined;

  const limitSize = (frame: VideoFrame) => {
    const { displayWidth, displayHeight, timestamp } = frame;

    if (displayWidth <= MAX_WIDTH && displayHeight <= MAX_HEIGHT) return frame;

    const { width, height } = fitReplaySize(displayWidth, displayHeight);

    if (canvas?.width !== width || canvas.height !== height)
      canvas = new OffscreenCanvas(width, height);

    const context = canvas.getContext('2d', { alpha: false });

    if (!context) throw new Error('Clip canvas unavailable');

    context.drawImage(frame, 0, 0, width, height);
    frame.close();

    return new VideoFrame(canvas, { timestamp });
  };

  new MediaStreamTrackProcessor({ track: source, maxBufferSize: 2 }).readable
    .pipeThrough(
      new TransformStream<VideoFrame, VideoFrame>({
        transform(frame, controller) {
          if (isDue(frame.timestamp)) controller.enqueue(limitSize(frame));
          else frame.close();
        }
      }),
      { signal: abort.signal }
    )
    .pipeTo(generator.writable, { signal: abort.signal })
    // ending the generated track stops the recorder
    .catch(() => generator.stop());

  return {
    track: generator,
    stop: () => {
      abort.abort();
      source.stop();
      generator.stop();
    }
  };
};

const createCanvasSource = (
  video: HTMLVideoElement,
  onError: () => void
): TReplayVideoSource => {
  const canvas = document.createElement('canvas');
  const size = fitReplaySize(video.videoWidth, video.videoHeight);
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Clip canvas unavailable');

  const draw = () => {
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) return;
    const ratio = Math.min(canvas.width / width, canvas.height / height);
    const w = width * ratio;
    const h = height * ratio;
    if (w < canvas.width || h < canvas.height) {
      context.fillStyle = '#000';
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(
      video,
      (canvas.width - w) / 2,
      (canvas.height - h) / 2,
      w,
      h
    );
  };

  draw();
  const track = canvas.captureStream(MAX_FPS).getVideoTracks()[0];
  if (!track) throw new Error('Clip video track unavailable');

  let stopped = false;
  let frame: number | undefined;
  let animation: number | undefined;
  let lastFrame = -Infinity;

  const schedule = () => {
    if (stopped) return;
    if (typeof video.requestVideoFrameCallback === 'function')
      frame = video.requestVideoFrameCallback(tick);
    else animation = requestAnimationFrame(tick);
  };
  const tick = (now: number) => {
    if (stopped) return;
    if (now - lastFrame >= 1000 / MAX_FPS - 2 && video.readyState >= 2) {
      try {
        draw();
        lastFrame = now;
      } catch {
        onError();
        return;
      }
    }
    schedule();
  };
  schedule();

  return {
    track,
    stop: () => {
      stopped = true;
      if (frame !== undefined) video.cancelVideoFrameCallback?.(frame);
      if (animation !== undefined) cancelAnimationFrame(animation);
      track.stop();
    }
  };
};

const createReplayVideoSource = (
  video: HTMLVideoElement,
  input: MediaStreamTrack,
  onError: () => void
) => createDirectSource(input) ?? createCanvasSource(video, onError);

export { createFramePacer, createReplayVideoSource, fitReplaySize };
