import { createReplaySlots } from './replay-slots';
import { createReplayVideoSource } from './replay-video-source';
import { createWebmReplay } from './webm-replay';

type TStopReason = 'stopped' | 'unavailable' | 'error';
type TOptions = {
  video: HTMLVideoElement;
  videoStream: MediaStream;
  audioStream?: MediaStream;
  onSeconds: (seconds: number) => void;
  onStop: (reason: TStopReason) => void;
  onManyBuffers?: () => void;
};

const SOURCE_CHECK_INTERVAL_MS = 1000;
const replaySlots = createReplaySlots();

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
  onStop,
  onManyBuffers
}: TOptions) => {
  const doc = video.ownerDocument;
  const input = videoStream.getVideoTracks()[0];
  const audio = audioStream?.getAudioTracks()[0];
  if (
    !supportsHighlights() ||
    !input ||
    input.readyState !== 'live' ||
    video.srcObject !== videoStream ||
    !video.videoWidth ||
    !video.videoHeight ||
    doc.hidden
  )
    throw new Error('Stream is not ready for clipping');

  const replay = createWebmReplay();
  const source = createReplayVideoSource(video, input, () => stop('error'));
  // Use only the selected remote stream's audio, never voice chat, system
  // playback, microphone, volume graph, or another participant's stream.
  const stream = new MediaStream([
    source.track,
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
      source.stop();
      throw error;
    }
  }

  let stopped = false;
  let releaseSlot: (() => void) | undefined;
  let muteTimeout: ReturnType<typeof setTimeout> | undefined;
  let queue = Promise.resolve();
  let queuedBytes = 0;
  let lastSeconds = -1;
  const stop = (reason: TStopReason = 'stopped') => {
    if (stopped) return;
    stopped = true;
    releaseSlot?.();
    releaseSlot = undefined;
    clearInterval(sourceCheck);
    doc.removeEventListener('visibilitychange', hidden);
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
    source.stop();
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
    if (doc.hidden) lost();
  };
  // the element may be reused for another stream without ending this track
  const sourceCheck = setInterval(() => {
    if (video.srcObject !== videoStream || input.readyState !== 'live') lost();
  }, SOURCE_CHECK_INTERVAL_MS);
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
  doc.addEventListener('visibilitychange', hidden);
  try {
    recorder.start(1000);
    releaseSlot = replaySlots.acquire(onManyBuffers);
  } catch (error) {
    stop('error');
    throw error;
  }
  if (input.muted) onMute();
  return { stop, clip: replay.clip, snapshot: replay.snapshot };
};

export type THighlightRecorder = ReturnType<typeof startHighlightRecorder>;
