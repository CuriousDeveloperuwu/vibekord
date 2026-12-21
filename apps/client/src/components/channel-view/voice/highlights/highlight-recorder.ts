import { createReplaySlots } from './replay-slots';
import { createWebmReplay } from './webm-replay';

type TStopReason = 'stopped' | 'unavailable' | 'error';
type TOptions = {
  video: HTMLVideoElement;
  videoStream: MediaStream;
  audioStream?: MediaStream;
  onSeconds: (seconds: number) => void;
  onStop: (reason: TStopReason) => void;
};

const replaySlots = createReplaySlots();
export const canStartHighlightRecorder = replaySlots.hasCapacity;

export const supportsHighlights = () =>
  typeof MediaRecorder !== 'undefined' &&
  typeof HTMLCanvasElement !== 'undefined' &&
  typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
  MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus');

export const startHighlightRecorder = ({
  video,
  videoStream,
  audioStream,
  onSeconds,
  onStop
}: TOptions) => {
  const input = videoStream.getVideoTracks()[0];
  const audio = audioStream?.getAudioTracks()[0];
  if (
    !supportsHighlights() ||
    !input ||
    input.readyState !== 'live' ||
    video.srcObject !== videoStream ||
    !video.videoWidth ||
    !video.videoHeight ||
    document.hidden
  )
    throw new Error('Stream is not ready for clipping');

  if (!canStartHighlightRecorder())
    throw new Error('Replay buffer limit reached');
  const replay = createWebmReplay();
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1920 / video.videoWidth, 1080 / video.videoHeight);
  canvas.width = Math.max(2, Math.floor((video.videoWidth * scale) / 2) * 2);
  canvas.height = Math.max(2, Math.floor((video.videoHeight * scale) / 2) * 2);
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Clip canvas unavailable');
  const draw = () => {
    const width = video.videoWidth,
      height = video.videoHeight;
    if (!width || !height) return;
    const ratio = Math.min(canvas.width / width, canvas.height / height);
    const w = width * ratio,
      h = height * ratio;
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
  const canvasStream = canvas.captureStream(60);
  const canvasTrack = canvasStream.getVideoTracks()[0];
  if (!canvasTrack) throw new Error('Clip video track unavailable');
  // Use only the selected remote stream's audio, never voice chat, system
  // playback, microphone, volume graph, or another participant's stream.
  const stream = new MediaStream([
    canvasTrack,
    ...(audio && audio.readyState === 'live' ? [audio] : [])
  ]);
  let recorder: MediaRecorder;
  const mimeType = audio
    ? 'video/webm;codecs=vp8,opus'
    : 'video/webm;codecs=vp8';
  const options: MediaRecorderOptions & {
    videoKeyFrameIntervalDuration?: number;
  } = {
    mimeType,
    videoBitsPerSecond: 6_000_000,
    audioBitsPerSecond: 96_000,
    videoKeyFrameIntervalDuration: 1000
  };
  try {
    recorder = new MediaRecorder(stream, options);
  } catch {
    // Older implementations may reject the optional keyframe interval.
    try {
      delete options.videoKeyFrameIntervalDuration;
      recorder = new MediaRecorder(stream, options);
    } catch (error) {
      canvasTrack.stop();
      throw error;
    }
  }

  let stopped = false;
  let releaseSlot: (() => void) | undefined;
  let frame: number | undefined;
  let animation: number | undefined;
  let lastFrame = -Infinity;
  let muteTimeout: ReturnType<typeof setTimeout> | undefined;
  let queue = Promise.resolve();
  let queuedBytes = 0;
  let lastSeconds = -1;
  const stop = (reason: TStopReason = 'stopped') => {
    if (stopped) return;
    stopped = true;
    releaseSlot?.();
    releaseSlot = undefined;
    if (frame !== undefined) video.cancelVideoFrameCallback?.(frame);
    if (animation !== undefined) cancelAnimationFrame(animation);
    document.removeEventListener('visibilitychange', hidden);
    input.removeEventListener('ended', lost);
    input.removeEventListener('mute', onMute);
    input.removeEventListener('unmute', onUnmute);
    onUnmute();
    audio?.removeEventListener('ended', lost);
    recorder.ondataavailable = null;
    recorder.onerror = null;
    recorder.onstop = null;
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      /* already stopped */
    }
    canvasTrack.stop();
    replay.clear();
    onStop(reason);
  };
  const lost = () => stop('unavailable');
  const onUnmute = () => {
    clearTimeout(muteTimeout);
    muteTimeout = undefined;
  };
  const onMute = () => {
    // a muted track may stop invoking requestVideoFrameCallback
    muteTimeout ??= setTimeout(lost, 3000);
  };
  const hidden = () => {
    if (document.hidden) lost();
  };
  const schedule = () => {
    if (stopped) return;
    if (typeof video.requestVideoFrameCallback === 'function')
      frame = video.requestVideoFrameCallback(tick);
    else animation = requestAnimationFrame(tick);
  };
  const tick = (now: number) => {
    if (stopped) return;
    if (
      video.srcObject !== videoStream ||
      input.readyState !== 'live' ||
      document.hidden
    ) {
      lost();
      return;
    }
    if (
      !input.muted &&
      now - lastFrame >= 1000 / 60 - 2 &&
      video.readyState >= 2
    ) {
      try {
        draw();
        lastFrame = now;
      } catch {
        stop('error');
        return;
      }
    }
    schedule();
  };
  recorder.ondataavailable = ({ data }) => {
    if (stopped || !data.size) return;
    queuedBytes += data.size;
    if (queuedBytes > 16 * 1024 * 1024) {
      stop('error');
      return;
    }
    queue = queue
      .then(async () => {
        if (stopped) return;
        const bytes = new Uint8Array(await data.arrayBuffer());
        if (stopped) return;
        replay.append(bytes);
        const seconds = replay.seconds;
        if (seconds !== lastSeconds) {
          lastSeconds = seconds;
          onSeconds(seconds);
        }
      })
      .catch(() => stop('error'))
      .finally(() => {
        queuedBytes -= data.size;
      });
  };
  recorder.onerror = () => stop('error');
  recorder.onstop = lost;
  input.addEventListener('ended', lost);
  input.addEventListener('mute', onMute);
  input.addEventListener('unmute', onUnmute);
  audio?.addEventListener('ended', lost);
  document.addEventListener('visibilitychange', hidden);
  try {
    releaseSlot = replaySlots.acquire();
    if (!releaseSlot) throw new Error('Replay buffer limit reached');
    recorder.start(1000);
  } catch (error) {
    stop('error');
    throw error;
  }
  if (input.muted) onMute();
  schedule();
  return { stop, clip: replay.clip, snapshot: replay.snapshot };
};

export type THighlightRecorder = ReturnType<typeof startHighlightRecorder>;
