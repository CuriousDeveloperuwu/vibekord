// This store is deliberately separate from voice settings. Raw monitoring is
// never connected to the voice producer or persisted across tests.
let raw = false;
const listeners = new Set<() => void>();
export const testMonitorStore = {
  getSnapshot: () => raw,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  set: (next: boolean) => {
    if (raw === next) return;
    raw = next;
    listeners.forEach((listener) => listener());
  }
};

export const createLocalMicrophoneMonitor = (
  context: AudioContext,
  stream: MediaStream,
  processed: AudioNode
): AudioNode => {
  const source = context.createMediaStreamSource(stream);
  const rawGain = context.createGain();
  const processedGain = context.createGain();
  const output = context.createGain();
  const update = () => {
    const useRaw = testMonitorStore.getSnapshot();
    // Exclusive routing: do not mix signals with different DSP latency.
    rawGain.gain.value = useRaw ? 1 : 0;
    processedGain.gain.value = useRaw ? 0 : 1;
  };
  update();
  source.connect(rawGain).connect(output);
  processed.connect(processedGain).connect(output);
  const unsubscribe = testMonitorStore.subscribe(update);
  const onState = () => {
    if (context.state !== 'closed') return;
    unsubscribe();
    context.removeEventListener('statechange', onState);
  };
  context.addEventListener('statechange', onState);
  return output;
};
