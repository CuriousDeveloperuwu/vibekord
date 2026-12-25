import { NoiseSuppression, type TDeviceSettings } from '../../types';

// Request 48 kHz from the capture device as an ideal, not a requirement.
// A MediaStreamAudioSourceNode resamples to the AudioContext's clock.
export const MICROPHONE_SAMPLE_RATE = 48000;

// Keep the call, processed local test and permission probe on the same
// capture policy. Browser NS is requested only for the browser NS mode.
export const getMicrophoneCaptureConstraints = ({
  microphoneId,
  autoGainControl,
  echoCancellation,
  noiseSuppression,
  stereoInput
}: Pick<
  TDeviceSettings,
  | 'microphoneId'
  | 'autoGainControl'
  | 'echoCancellation'
  | 'noiseSuppression'
  | 'stereoInput'
>): MediaTrackConstraints => ({
  deviceId:
    microphoneId && microphoneId !== 'default'
      ? { exact: microphoneId }
      : undefined,
  autoGainControl,
  echoCancellation,
  noiseSuppression: noiseSuppression === NoiseSuppression.STANDARD,
  sampleRate: { ideal: MICROPHONE_SAMPLE_RATE },
  channelCount: stereoInput ? 2 : 1
});

export const createMicrophoneAudioContext = (): AudioContext => {
  const context = new AudioContext({ sampleRate: MICROPHONE_SAMPLE_RATE });
  if (context.sampleRate !== MICROPHONE_SAMPLE_RATE) {
    void context.close().catch(() => undefined);
    throw new Error('Unable to create a 48 kHz microphone context');
  }
  return context;
};
