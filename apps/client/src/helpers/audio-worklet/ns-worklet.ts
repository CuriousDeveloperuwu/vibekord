import {
  createDeepFilterNetChain,
  type TCaptureDspSettings
} from '@/helpers/audio-worklet/deepfilternet-worklet';
import type { NoiseSuppression } from '@/types';
import type { TMicrophoneDspScope } from './microphone-dsp-status';

export type TNsChain = {
  outputTrack: MediaStreamTrack;
  contexts: AudioContext[];
  updateSettings: (
    mode: NoiseSuppression,
    capture?: TCaptureDspSettings
  ) => Promise<void>;
};

// All modes, including off and browser-only, share the stable 48 kHz graph.
const createNsChain = (
  noiseSuppression: NoiseSuppression,
  stream: MediaStream,
  scope: TMicrophoneDspScope,
  capture?: TCaptureDspSettings
): Promise<TNsChain> =>
  createDeepFilterNetChain(stream, noiseSuppression, scope, capture);

export { createNsChain };
