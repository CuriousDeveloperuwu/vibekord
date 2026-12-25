import { createWorkletLoader } from './create-worklet-loader';

const processorUrl = new URL(
  '../../audio-worklets/de-esser-processor.js',
  import.meta.url
);
const { ensureLoaded } = createWorkletLoader({
  url: processorUrl.href,
  errorLabel: 'de-esser'
});

export const createDeEsserWorklet = async (
  context: AudioContext,
  channels: number
) => {
  await ensureLoaded(context);

  return new AudioWorkletNode(context, 'vibekord-de-esser', {
    channelCount: channels,
    channelCountMode: 'explicit',
    outputChannelCount: [channels]
  });
};
