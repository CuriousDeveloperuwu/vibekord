import { expect, spyOn, test } from 'bun:test';
import { createStreamAudioPlayback } from '../stream-audio-playback';

test('returns to native playback and releases only the boost graph', async () => {
  const events = new EventTarget();
  const remoteTrack = { stop: () => {} };
  const outputTrack = { stop: () => {} };
  const original = { getTracks: () => [remoteTrack] } as unknown as MediaStream;
  const output = { getTracks: () => [outputTrack] } as unknown as MediaStream;
  const createNode = () => ({ connect: () => {}, disconnect: () => {} });
  const remoteStop = spyOn(remoteTrack, 'stop');
  const outputStop = spyOn(outputTrack, 'stop');
  const context = {
    state: 'running',
    currentTime: 0,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    close: async () => {},
    createMediaStreamSource: createNode,
    createGain: () => ({
      ...createNode(),
      gain: { cancelScheduledValues: () => {}, setTargetAtTime: () => {} }
    }),
    createMediaStreamDestination: () => ({ stream: output })
  };
  const closeContext = spyOn(context, 'close');
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldContext = Object.getOwnPropertyDescriptor(
    globalThis,
    'AudioContext'
  );
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: events
  });
  Object.defineProperty(globalThis, 'AudioContext', {
    configurable: true,
    value: function FakeAudioContext() {
      return context;
    }
  });

  const element = {
    srcObject: null,
    muted: false,
    volume: 1
  } as unknown as HTMLAudioElement;
  const playback = createStreamAudioPlayback(element, original, () => {
    throw new Error('Boost graph could not be created');
  });

  try {
    playback.update(150, false);
    expect(element.srcObject).toBe(output);
    playback.update(100, false);
    playback.update(150, false);
    await Bun.sleep(400);
    expect(element.srcObject).toBe(output);
    expect(closeContext).not.toHaveBeenCalled();

    playback.update(50, false);
    await Bun.sleep(400);
    expect(element.srcObject).toBe(original);
    expect(element.volume).toBe(0.5);
    expect(outputStop).toHaveBeenCalledTimes(1);
    expect(closeContext).toHaveBeenCalledTimes(1);
    expect(remoteStop).not.toHaveBeenCalled();
  } finally {
    playback.dispose();
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (oldContext)
      Object.defineProperty(globalThis, 'AudioContext', oldContext);
    else Reflect.deleteProperty(globalThis, 'AudioContext');
  }
});
