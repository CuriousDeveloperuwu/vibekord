import { formatEchoCancellation, type TEchoCancellationState } from './speech-cleanup';

export type TMicrophoneDspScope = 'voice' | 'test';
export type TMicrophoneDspEngine = 'deep' | 'rnnoise' | 'browser' | 'none';
export type TMicrophoneDspStatus = {
  phase: 'idle' | 'starting' | 'switching' | 'active' | 'failed' | 'paused';
  engine?: TMicrophoneDspEngine;
  sampleRate?: number;
  inputSampleRate?: number;
  fallback?: boolean;
  echoCancellation?: TEchoCancellationState;
  echoCancellationRequested?: boolean;
  strongCleanup?: boolean;
};

const idle: TMicrophoneDspStatus = { phase: 'idle' };
const createStatusStore = () => {
  let status = idle;
  let generation = 0;
  const listeners = new Set<() => void>();
  const publish = (next: TMicrophoneDspStatus) => {
    if (status.phase === next.phase && status.engine === next.engine &&
        status.sampleRate === next.sampleRate && status.inputSampleRate === next.inputSampleRate &&
        status.fallback === next.fallback && status.echoCancellation === next.echoCancellation &&
        status.echoCancellationRequested === next.echoCancellationRequested &&
        status.strongCleanup === next.strongCleanup) return;
    status = next;
    listeners.forEach((listener) => listener());
  };
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => status,
    reset: () => { generation++; publish(idle); },
    begin: () => {
      const token = ++generation;
      publish({ phase: 'starting' });
      return {
        isCurrent: () => generation === token,
        update: (next: TMicrophoneDspStatus) => {
          if (generation === token) publish(next);
        },
        clear: () => {
          if (generation === token) { generation++; publish(idle); }
        }
      };
    }
  };
};

export const voiceMicDspStatus = createStatusStore();
export const testMicDspStatus = createStatusStore();
export const microphoneDspStore = (scope: TMicrophoneDspScope) =>
  scope === 'voice' ? voiceMicDspStatus : testMicDspStatus;

const labels: Record<TMicrophoneDspEngine, string> = {
  deep: 'DeepFilterNet3', rnnoise: 'RNNoise', browser: 'WebRTC NS',
  none: 'App noise suppression off'
};

export const formatMicrophoneDspStatus = (status: TMicrophoneDspStatus) => {
  switch (status.phase) {
    case 'idle': return 'Inactive';
    case 'starting': return 'Initializing…';
    case 'switching': return 'Switching DSP — muted';
    case 'failed': return 'DSP failed — muted';
    case 'paused': return 'Audio context paused';
    case 'active':
      return `${status.engine ? labels[status.engine] : 'Unknown'}${status.fallback ? ' (fallback)' : ''} · ${status.sampleRate === 48000 ? '48 kHz' : 'Unknown rate'}${status.strongCleanup ? ' · Strong cleanup' : ''}${status.echoCancellation ? ` · ${formatEchoCancellation(status.echoCancellation, status.echoCancellationRequested)}` : ''}`;
  }
};
