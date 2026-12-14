import {
  getStreamPlaybackLevels,
  normalizeStreamVolume
} from './stream-volume';

// One context for all boosted streams, not one audio thread per participant.
const BOOST_RELEASE_DELAY_MS = 350;
let sharedContext: AudioContext | undefined;
let contextUsers = 0;

const resumeContext = () => {
  const context = sharedContext;

  if (context && context.state !== 'running' && context.state !== 'closed') {
    void context.resume().catch(() => {
      // The native audio path remains available until Web Audio can resume.
    });
  }
};

const activationEvents = [
  'pointerdown',
  'pointerup',
  'keydown',
  'click'
] as const;

const acquireContext = () => {
  if (!sharedContext) {
    sharedContext = new AudioContext();
    for (const event of activationEvents) {
      window.addEventListener(event, resumeContext, true);
    }
  }

  contextUsers++;
  resumeContext();
  return sharedContext;
};

const releaseContext = () => {
  if (--contextUsers > 0) return;

  const context = sharedContext;
  sharedContext = undefined;
  for (const event of activationEvents) {
    window.removeEventListener(event, resumeContext, true);
  }
  if (context && context.state !== 'closed') {
    void context.close().catch(() => {});
  }
};

type TBoostGraph = {
  context: AudioContext;
  source: MediaStreamAudioSourceNode;
  gain: GainNode;
  destination: MediaStreamAudioDestinationNode;
};

const createBoostGraph = (stream: MediaStream): TBoostGraph => {
  const context = acquireContext();
  let source: MediaStreamAudioSourceNode | undefined;
  let gain: GainNode | undefined;
  let destination: MediaStreamAudioDestinationNode | undefined;

  try {
    source = context.createMediaStreamSource(stream);
    gain = context.createGain();
    destination = context.createMediaStreamDestination();
    source.connect(gain);
    gain.connect(destination);

    return { context, source, gain, destination };
  } catch (error) {
    source?.disconnect();
    gain?.disconnect();
    destination?.stream.getTracks().forEach((track) => track.stop());
    releaseContext();
    throw error;
  }
};

// Keep the HTMLAudioElement as the sole output, including its setSinkId routing.
// A MediaStreamSource does not consume or stop the original remote track.
const createStreamAudioPlayback = (
  element: HTMLAudioElement,
  stream: MediaStream,
  onBoostUnavailable: (error: unknown) => void
) => {
  let graph: TBoostGraph | undefined;
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;
  let graphFailed = false;
  let volume = 0;
  let muted = true;
  let disposed = false;

  element.muted = true;
  element.srcObject = stream;

  const apply = () => {
    if (disposed) return;

    const useBoost = graph?.context.state === 'running';
    const levels = getStreamPlaybackLevels(volume, useBoost);
    const output = useBoost && graph ? graph.destination.stream : stream;

    // Set gain and mute before attaching a potentially audible source.
    element.muted = muted;
    element.volume = levels.elementVolume;
    if (graph && useBoost) {
      const now = graph.context.currentTime;
      graph.gain.gain.cancelScheduledValues(now);
      graph.gain.gain.setTargetAtTime(levels.gain, now, 0.015);
    }
    if (element.srcObject !== output) {
      element.srcObject = output;
    }
  };

  const freeGraph = () => {
    const previous = graph;
    if (!previous) return;

    graph = undefined;
    previous.context.removeEventListener('statechange', apply);
    // switch back to native playback before stopping the generated track
    apply();
    previous.source.disconnect();
    previous.gain.disconnect();
    const tracks = previous.destination.stream.getTracks();
    tracks.forEach((track) => track.stop());
    releaseContext();
  };

  return {
    update: (nextVolume: number, nextMuted: boolean) => {
      if (disposed) return;
      volume = normalizeStreamVolume(nextVolume);
      muted = nextMuted;

      // Native playback is unchanged until the first request above 100%.
      if (volume > 100 && !graph && !graphFailed) {
        try {
          graph = createBoostGraph(stream);
          graph.context.addEventListener('statechange', apply);
        } catch (error) {
          graphFailed = true;
          onBoostUnavailable(error);
        }
      }

      if (volume > 100 && releaseTimer !== undefined) {
        clearTimeout(releaseTimer);
        releaseTimer = undefined;
      } else if (volume <= 100 && graph && releaseTimer === undefined) {
        releaseTimer = setTimeout(() => {
          releaseTimer = undefined;
          freeGraph();
        }, BOOST_RELEASE_DELAY_MS);
      }

      apply();
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      element.muted = true;
      element.srcObject = null;

      clearTimeout(releaseTimer);
      freeGraph();
    }
  };
};

export { createStreamAudioPlayback };
