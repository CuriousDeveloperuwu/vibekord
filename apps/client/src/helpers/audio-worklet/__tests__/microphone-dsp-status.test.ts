import { expect, test } from 'bun:test';
import { microphoneDspStore } from '../microphone-dsp-status';

test('publishes measured data for one capture and ignores updates from the previous capture', () => {
  const store = microphoneDspStore('test');
  const first = store.begin('deep');
  let updates = 0;
  const unsubscribe = store.subscribe(() => {
    updates++;
  });

  try {
    const active = {
      phase: 'active',
      engine: 'rnnoise',
      requestedEngine: 'deep',
      sampleRate: 48000,
      inputSampleRate: 44100,
      fallbackReason: 'overload',
      overloadLoad: 0.8
    } as const;

    first.update(active);
    first.update({ ...active });
    expect(updates).toBe(1);
    expect(store.getSnapshot()).toEqual(active);

    const next = store.begin('browser');
    first.update({ ...active, clipping: true });
    first.clear();
    expect(store.getSnapshot()).toEqual({
      phase: 'starting',
      requestedEngine: 'browser'
    });
    next.clear();
    expect(store.getSnapshot()).toEqual({ phase: 'idle' });
  } finally {
    unsubscribe();
    store.reset();
  }
});
