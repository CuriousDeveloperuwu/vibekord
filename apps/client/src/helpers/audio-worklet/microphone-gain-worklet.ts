import { createWorkletLoader } from './create-worklet-loader';

const processorUrl = new URL(
  '../../audio-worklets/microphone-gain-processor.js',
  import.meta.url
);
const { ensureLoaded } = createWorkletLoader({
  url: processorUrl.href,
  errorLabel: 'microphone gain'
});

export const createMicrophoneGainWorklet = async (
  context: AudioContext,
  channels: number
) => {
  await ensureLoaded(context);

  return new AudioWorkletNode(context, 'vibekord-microphone-gain', {
    channelCount: channels,
    channelCountMode: 'explicit',
    numberOfInputs: 2,
    outputChannelCount: [channels]
  });
};
