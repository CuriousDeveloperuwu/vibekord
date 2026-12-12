// Request 48 kHz from the capture device as an ideal, not a requirement.
// A MediaStreamAudioSourceNode resamples to the AudioContext's clock.
export const MICROPHONE_SAMPLE_RATE = 48000;

export const createMicrophoneAudioContext = (): AudioContext => {
  const context = new AudioContext({ sampleRate: MICROPHONE_SAMPLE_RATE });
  if (context.sampleRate !== MICROPHONE_SAMPLE_RATE) {
    void context.close().catch(() => undefined);
    throw new Error('Unable to create a 48 kHz microphone context');
  }
  return context;
};
