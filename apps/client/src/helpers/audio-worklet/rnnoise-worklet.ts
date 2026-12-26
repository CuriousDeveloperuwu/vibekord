import { getClientAssetUrl } from '../bundled-client';
import {
  createWorkletLoader,
  isAudioWorkletSupported
} from './create-worklet-loader';

const RNNOISE_WORKLET_URL = getClientAssetUrl('rnnoise/rnnoise-bundle.js');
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

export { createRnnoiseNode };
