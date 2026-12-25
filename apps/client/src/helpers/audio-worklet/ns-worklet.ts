import {
  createDeepFilterNetChain,
  type TCaptureDspSettings,
  type TGateConfig
} from '@/helpers/audio-worklet/deepfilternet-worklet';
import type { NoiseSuppression } from '@/types';
import type { TMicrophoneDspScope } from './microphone-dsp-status';

export type TNsChain = {
  outputTrack: MediaStreamTrack;
  contexts: AudioContext[];
  updateGate: (config: TGateConfig) => void;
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
  capture?: TCaptureDspSettings,
  gate?: TGateConfig,
  stereo?: boolean
): Promise<TNsChain> =>
  createDeepFilterNetChain(
    stream,
    noiseSuppression,
    scope,
    capture,
    gate,
    stereo
  );

export { createNsChain };
