import { useOwnVoiceUser } from '@/features/server/hooks';
import { useVoicePopout } from '@/helpers/voice-popout';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createSpeakingDetector, getLevelDb } from './speaking-detector';

type TSpeakingListener = (isSpeaking: boolean) => void;

type TStreamMonitor = {
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
  detector: ReturnType<typeof createSpeakingDetector>;
  isSpeaking: boolean;
  listeners: Set<TSpeakingListener>;
};

// covers the time between two polls, so no short sound is missed
const ANALYSER_FFT_SIZE = 4096;
// speaking indicators use a fixed cadence across display refresh rates.
const ANALYSER_POLL_INTERVAL_MS = 50;
const RESUME_RETRY_MS = 1000;

const monitors = new Map<MediaStream, TStreamMonitor>();

let audioContext: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
let lastResumeAt = -Infinity;

// A context may start or become suspended, for example before the first click
// or after an output device change. It only delivers silence until resumed.
const ensureRunning = (context: AudioContext, now: number) => {
  if (context.state === 'running') return true;

  if (context.state !== 'closed' && now - lastResumeAt >= RESUME_RETRY_MS) {
    lastResumeAt = now;
    context.resume().catch(() => undefined);
  }

  return false;
};

const pollMonitors = () => {
  const now = performance.now();

  if (!audioContext || !ensureRunning(audioContext, now)) return;

  monitors.forEach((monitor) => {
    monitor.analyser.getFloatTimeDomainData(monitor.samples);

    const isSpeaking = monitor.detector.observe(
      getLevelDb(monitor.samples),
      now
    );

    if (isSpeaking === monitor.isSpeaking) return;

    monitor.isSpeaking = isSpeaking;
    monitor.listeners.forEach((listener) => listener(isSpeaking));
  });
};

const createMonitor = (
  context: AudioContext,
  stream: MediaStream
): TStreamMonitor => {
  const analyser = context.createAnalyser();
  const source = context.createMediaStreamSource(stream);

  analyser.fftSize = ANALYSER_FFT_SIZE;
  source.connect(analyser);

  return {
    source,
    analyser,
    samples: new Float32Array(analyser.fftSize),
    detector: createSpeakingDetector(),
    isSpeaking: false,
    listeners: new Set()
  };
};

const subscribeToSpeaking = (
  stream: MediaStream,
  listener: TSpeakingListener
) => {
  if (!audioContext) {
    audioContext = new AudioContext();
    lastResumeAt = -Infinity;
  }

  let monitor = monitors.get(stream);

  if (!monitor) {
    try {
      monitor = createMonitor(audioContext, stream);
    } catch (error) {
      if (monitors.size === 0) {
        const unusedContext = audioContext;
        audioContext = null;
        unusedContext.close().catch(() => undefined);
      }

      throw error;
    }

    monitors.set(stream, monitor);
  }

  monitor.listeners.add(listener);
  listener(monitor.isSpeaking);

  if (timer === undefined) {
    timer = setInterval(pollMonitors, ANALYSER_POLL_INTERVAL_MS);
  }

  const subscribedMonitor = monitor;

  return () => {
    subscribedMonitor.listeners.delete(listener);

    if (subscribedMonitor.listeners.size > 0) return;

    subscribedMonitor.source.disconnect();
    monitors.delete(stream);

    if (monitors.size > 0) return;

    clearInterval(timer);
    timer = undefined;
    const retiredContext = audioContext;
    audioContext = null;
    retiredContext?.close().catch(() => undefined);
  };
};

const subscribeToVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};

const isDocumentVisible = () => !document.hidden;

const useIsSpeaking = (audioStream: MediaStream | undefined) => {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const ownVoiceUser = useOwnVoiceUser();
  const soundMuted = ownVoiceUser?.state.soundMuted;
  const isPoppedOut = !!useVoicePopout();
  const isMainVisible = useSyncExternalStore(
    subscribeToVisibility,
    isDocumentVisible
  );
  const visible = isMainVisible || isPoppedOut;

  useEffect(() => {
    if (!audioStream || soundMuted || !visible) {
      setIsSpeaking(false);
      return;
    }

    try {
      const unsubscribe = subscribeToSpeaking(audioStream, setIsSpeaking);

      return () => {
        unsubscribe();
        setIsSpeaking(false);
      };
    } catch (error) {
      console.warn('Audio level detection not supported:', error);
    }
  }, [audioStream, soundMuted, visible]);

  return isSpeaking;
};

export { useIsSpeaking };
