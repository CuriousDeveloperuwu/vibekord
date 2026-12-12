import { suggestMicrophoneCalibration } from '@sharkord/shared';

export const measureMicrophoneCalibration = async (
  microphoneId: string,
  signal: AbortSignal,
  onSpeech: () => void
) => {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId:
        microphoneId && microphoneId !== 'default'
          ? { exact: microphoneId }
          : undefined,
      channelCount: 1,
      autoGainControl: false,
      noiseSuppression: false,
      echoCancellation: false
    },
    video: false
  });

  let context: AudioContext | undefined;
  try {
    signal.throwIfAborted();
    const [track] = stream.getAudioTracks();
    if (!track) throw new Error('Missing microphone track');
    context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    const silent = context.createGain();
    silent.gain.value = 0;
    source.connect(analyser);
    analyser.connect(silent);
    silent.connect(context.destination);

    const close = () => {
      track.stop();
      if (context?.state !== 'closed') context?.close().catch(() => undefined);
    };
    signal.addEventListener('abort', close, { once: true });

    try {
      await context.resume();
      const samples = new Float32Array(analyser.fftSize);
      const collect = async (count: number, warmup: number) => {
        const levels: number[] = [];
        let peak = 0;
        for (let frame = -warmup; frame < count; frame++) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          signal.throwIfAborted();
          if (
            track.readyState !== 'live' ||
            context?.state !== 'running' ||
            document.hidden
          ) {
            throw new Error('Microphone capture interrupted');
          }
          if (frame < 0) continue;
          analyser.getFloatTimeDomainData(samples);
          let power = 0;
          for (const sample of samples) {
            power += sample * sample;
            peak = Math.max(peak, Math.abs(sample));
          }
          levels.push(10 * Math.log10(Math.max(1e-12, power / samples.length)));
        }
        return { levels, peak };
      };
      const quiet = await collect(40, 10);
      onSpeech();
      const spoken = await collect(65, 16);
      return suggestMicrophoneCalibration(
        quiet.levels,
        spoken.levels,
        spoken.peak
      );
    } finally {
      signal.removeEventListener('abort', close);
    }
  } finally {
    for (const track of stream.getTracks()) track.stop();
    if (context?.state !== 'closed') context?.close().catch(() => undefined);
  }
};
