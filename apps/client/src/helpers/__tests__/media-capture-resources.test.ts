import { test } from 'bun:test';
import { strict as assert } from 'node:assert';
import { NoiseSuppression } from '../../types';
import { getMicrophoneCaptureConstraints } from '../audio-worklet/microphone-context';
import { releaseCaptureResources } from '../media-capture-resources';

const makeTrack = (fail = false) => {
  const state = { stops: 0, readyState: 'live' };
  const track = {
    get readyState() {
      return state.readyState;
    },
    stop: () => {
      state.stops++;
      if (fail) throw new Error('stop failed');
      state.readyState = 'ended';
    }
  } as unknown as MediaStreamTrack;
  return { track, state };
};
const makeStream = (...tracks: MediaStreamTrack[]) =>
  ({ getTracks: () => tracks }) as unknown as MediaStream;
const makeContext = (fail: 'sync' | 'async' | 'no' = 'no') => {
  const state = { closes: 0, status: 'running' };
  const context = {
    get state() {
      return state.status;
    },
    close: () => {
      state.closes++;
      if (fail === 'sync') throw new Error('close threw');
      if (fail === 'async') return Promise.reject(new Error('close rejected'));
      state.status = 'closed';
      return Promise.resolve();
    }
  } as unknown as AudioContext;
  return { context, state };
};
const makeWorklet = (fail = false) => {
  const state = { disconnects: 0, onmessage: () => {} };
  const worklet = {
    port: state,
    disconnect: () => {
      state.disconnects++;
      if (fail) throw new Error('disconnect failed');
    }
  } as unknown as AudioWorkletNode;
  return { worklet, state };
};
const makePlayback = (stream: MediaStream) => {
  const state = { srcObject: stream as MediaStream | null, pauses: 0 };
  const element = {
    get srcObject() {
      return state.srcObject;
    },
    set srcObject(next: MediaStream | null) {
      state.srcObject = next;
    },
    pause: () => state.pauses++
  } as unknown as HTMLAudioElement;
  return { element, state };
};

const settings = {
  microphoneId: undefined as string | undefined,
  autoGainControl: true,
  echoCancellation: false,
  noiseSuppression: NoiseSuppression.DEEPFILTERNET,
  stereoInput: false
};

test('same mono capture policy for all noise suppression modes', () => {
  for (const mode of Object.values(NoiseSuppression)) {
    assert.deepEqual(
      getMicrophoneCaptureConstraints({ ...settings, noiseSuppression: mode }),
      {
        deviceId: undefined,
        autoGainControl: true,
        echoCancellation: false,
        noiseSuppression: mode === NoiseSuppression.STANDARD,
        sampleRate: { ideal: 48000 },
        channelCount: 1
      }
    );
  }
});

test('requests two channels only for stereo input', () => {
  const constraints = getMicrophoneCaptureConstraints({
    ...settings,
    stereoInput: true
  });
  assert.equal(constraints.channelCount, 2);
});

test('default device stays unconstrained; explicit devices remain exact', () => {
  for (const microphoneId of [undefined, '', 'default']) {
    assert.equal(
      getMicrophoneCaptureConstraints({ ...settings, microphoneId }).deviceId,
      undefined
    );
  }
  const constraints = getMicrophoneCaptureConstraints({
    ...settings,
    microphoneId: 'approved-input',
    autoGainControl: false,
    echoCancellation: true
  });
  assert.deepEqual(constraints.deviceId, { exact: 'approved-input' });
  assert.equal(constraints.autoGainControl, false);
  assert.equal(constraints.echoCancellation, true);
});

test('releases raw, DSP and gated tracks and deduplicates shared resources', () => {
  const raw = makeTrack();
  const dsp = makeTrack();
  const gate = makeTrack();
  const context = makeContext();
  const node = makeWorklet();
  const stream = makeStream(raw.track);
  releaseCaptureResources({
    streams: [stream, stream, makeStream(dsp.track, gate.track)],
    tracks: [raw.track, dsp.track, gate.track, undefined],
    worklets: [node.worklet, node.worklet, null],
    contexts: [context.context, context.context, undefined]
  });
  assert.deepEqual(
    [raw.state.stops, dsp.state.stops, gate.state.stops],
    [1, 1, 1]
  );
  assert.equal(context.state.closes, 1);
  assert.equal(node.state.disconnects, 1);
  assert.equal(node.state.onmessage, null);
});

test('already-ended tracks and closed contexts are not stopped again', () => {
  const raw = makeTrack();
  const ctx = makeContext();
  const owned = { tracks: [raw.track], contexts: [ctx.context] };
  releaseCaptureResources(owned);
  releaseCaptureResources(owned);
  assert.equal(raw.state.stops, 1);
  assert.equal(ctx.state.closes, 1);
});

test('a stale release cannot detach playback from the newer test', () => {
  const old = makeTrack();
  const next = makeTrack();
  const oldStream = makeStream(old.track);
  const nextStream = makeStream(next.track);
  const playback = makePlayback(nextStream);
  releaseCaptureResources({
    streams: [oldStream],
    playback: { element: playback.element, stream: oldStream }
  });
  assert.equal(old.state.stops, 1);
  assert.equal(next.state.stops, 0);
  assert.equal(playback.state.srcObject, nextStream);
  assert.equal(playback.state.pauses, 0);
});

test('owned playback is paused and detached even when the element is unmounted', () => {
  const track = makeTrack();
  const stream = makeStream(track.track);
  const playback = makePlayback(stream);
  releaseCaptureResources({
    streams: [stream],
    playback: { element: playback.element, stream }
  });
  assert.equal(track.state.stops, 1);
  assert.equal(playback.state.pauses, 1);
  assert.equal(playback.state.srcObject, null);
});

test('sync errors and rejected closes cannot interrupt remaining cleanup', async () => {
  const errors: unknown[] = [];
  const badTrack = makeTrack(true);
  const goodTrack = makeTrack();
  const badNode = makeWorklet(true);
  const goodNode = makeWorklet();
  const badContext = makeContext('sync');
  const rejectedContext = makeContext('async');
  const goodContext = makeContext();
  releaseCaptureResources(
    {
      tracks: [badTrack.track, goodTrack.track],
      worklets: [badNode.worklet, goodNode.worklet],
      contexts: [
        badContext.context,
        rejectedContext.context,
        goodContext.context
      ]
    },
    (error) => errors.push(error)
  );
  // Synchronous cleanup must finish without waiting for close promises.
  assert.equal(goodTrack.state.stops, 1);
  assert.equal(goodNode.state.disconnects, 1);
  assert.equal(goodContext.state.closes, 1);
  await Promise.resolve();
  assert.equal(errors.length, 4);
});

test('late capture results can be retired independently of the active owner', () => {
  const raw = makeTrack();
  const replacement = makeTrack();
  const lateOutput = makeTrack();
  const lateContext = makeContext();
  releaseCaptureResources({ streams: [makeStream(raw.track)] });
  releaseCaptureResources({
    tracks: [lateOutput.track],
    contexts: [lateContext.context]
  });
  assert.equal(raw.state.stops, 1);
  assert.equal(lateOutput.state.stops, 1);
  assert.equal(lateContext.state.closes, 1);
  assert.equal(replacement.state.stops, 0);
});
