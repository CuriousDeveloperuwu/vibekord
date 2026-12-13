import type { TEchoCancellationState } from './speech-cleanup';

export type TMicrophoneDspScope = 'voice' | 'test';
export type TMicrophoneDspEngine = 'deep' | 'rnnoise' | 'browser' | 'none';
export type TMicrophoneFallbackReason =
  'overload' | 'initialization' | 'processor';
export type TMicrophoneProcessingLoad = {
  p95Load: number;
  frames: number;
  slowFrames: number;
};
export type TMicrophoneDspStatus = {
  phase: 'idle' | 'starting' | 'switching' | 'active' | 'failed' | 'paused';
  engine?: TMicrophoneDspEngine;
  requestedEngine?: TMicrophoneDspEngine;
  sampleRate?: number;
  inputSampleRate?: number;
  echoCancellation?: TEchoCancellationState;
  echoCancellationRequested?: boolean;
  strongCleanup?: boolean;
  clipping?: boolean;
  overloadLoad?: number;
  fallbackReason?: TMicrophoneFallbackReason;
  processingLoad?: TMicrophoneProcessingLoad;
};

const idle: TMicrophoneDspStatus = { phase: 'idle' };
const createStatusStore = () => {
  let status = idle;
  let generation = 0;
  const listeners = new Set<() => void>();
  const publish = (next: TMicrophoneDspStatus) => {
    if (
      status.phase === next.phase &&
      status.engine === next.engine &&
      status.requestedEngine === next.requestedEngine &&
      status.sampleRate === next.sampleRate &&
      status.inputSampleRate === next.inputSampleRate &&
      status.echoCancellation === next.echoCancellation &&
      status.echoCancellationRequested === next.echoCancellationRequested &&
      status.strongCleanup === next.strongCleanup &&
      status.clipping === next.clipping &&
      status.overloadLoad === next.overloadLoad &&
      status.fallbackReason === next.fallbackReason &&
      status.processingLoad === next.processingLoad
    )
      return;
    status = next;
    listeners.forEach((listener) => listener());
  };
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => status,
    reset: () => {
      generation++;
      publish(idle);
    },
    begin: (requestedEngine?: TMicrophoneDspEngine) => {
      const token = ++generation;
      publish({ phase: 'starting', requestedEngine });
      return {
        isCurrent: () => generation === token,
        update: (next: TMicrophoneDspStatus) => {
          if (generation === token) publish(next);
        },
        clear: () => {
          if (generation === token) {
            generation++;
            publish(idle);
          }
        }
      };
    }
  };
};

export const voiceMicDspStatus = createStatusStore();
export const testMicDspStatus = createStatusStore();
export const microphoneDspStore = (scope: TMicrophoneDspScope) =>
  scope === 'voice' ? voiceMicDspStatus : testMicDspStatus;
