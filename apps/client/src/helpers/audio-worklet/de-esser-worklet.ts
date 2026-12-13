import { createWorkletLoader } from './create-worklet-loader';

const processorUrl = new URL(
  '../../audio-worklets/de-esser-processor.js',
  import.meta.url
);
const { ensureLoaded } = createWorkletLoader({
  url: processorUrl.href,
  errorLabel: 'de-esser'
});

export const createDeEsserWorklet = async (context: AudioContext) => {
  await ensureLoaded(context);

  return new AudioWorkletNode(context, 'vibekord-de-esser', {
    channelCount: 1,
    channelCountMode: 'explicit',
    outputChannelCount: [1]
  });
};
