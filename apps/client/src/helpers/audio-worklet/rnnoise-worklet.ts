import {
  createWorkletLoader,
  isAudioWorkletSupported
} from './create-worklet-loader';
import { createMicrophoneAudioContext } from './microphone-context';

const RNNOISE_WORKLET_URL = '/rnnoise/rnnoise-bundle.js';
const RNNOISE_WORKLET_NAME = 'RnnoiseProcessor';
const RNNOISE_SAMPLE_RATE = 48000;
const RNNOISE_READY_TIMEOUT_MS = 10000;
const RNNOISE_CACHE_NAME = 'rnnoise-worklet-v1';

const { ensureLoaded: ensureWorkletLoaded } = createWorkletLoader({
  url: RNNOISE_WORKLET_URL,
  cacheName: RNNOISE_CACHE_NAME,
  errorLabel: 'RNNoise'
});

const waitForReady = (node: AudioWorkletNode) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new Error('RNNoise worklet timed out waiting for WASM ready signal')
      );
    }, RNNOISE_READY_TIMEOUT_MS);

    node.port.onmessage = (e) => {
      if (e.data === 'ready') {
        clearTimeout(timer);
        resolve();
      }
    };

    node.onprocessorerror = (e) => {
      clearTimeout(timer);
      reject(e);
    };
  });

type TRnnoiseChain = {
  outputTrack: MediaStreamTrack;
  contexts: AudioContext[];
};

const createRnnoiseNode = async (ctx: AudioContext) => {
  if (!isAudioWorkletSupported() || ctx.sampleRate !== RNNOISE_SAMPLE_RATE) {
    throw new Error('RNNoise requires AudioWorklet and a 48 kHz context');
  }

  await ensureWorkletLoaded(ctx);
  const node = new AudioWorkletNode(ctx, RNNOISE_WORKLET_NAME, {
    outputChannelCount: [2]
  });

  try {
    // Register the listener before yielding to the browser.
    const ready = waitForReady(node);
    await Promise.all([ctx.resume(), ready]);
    node.onprocessorerror = null;
    node.port.onmessage = null;
    return node;
  } catch (error) {
    node.disconnect();
    node.port.close();
    throw error;
  }
};

const createRnnoiseChain = async (
  inputStream: MediaStream
): Promise<TRnnoiseChain> => {
  // Web Audio resamples the incoming device stream to the context rate.
  const ctx = createMicrophoneAudioContext();
  try {
    const node = await createRnnoiseNode(ctx);
    const source = ctx.createMediaStreamSource(inputStream);
    const destination = ctx.createMediaStreamDestination();
    source.connect(node).connect(destination);
    const outputTrack = destination.stream.getAudioTracks()[0];
    if (!outputTrack) throw new Error('RNNoise produced no output track');
    return { outputTrack, contexts: [ctx] };
  } catch (error) {
    await ctx.close().catch(() => undefined);
    throw error;
  }
};

export { createRnnoiseChain, createRnnoiseNode };
