import {
  createDefaultVoiceEffects,
  normalizeVoiceEffects,
  type TVoiceEffects
} from '@sharkord/shared';
import { createDeEsserWorklet } from './de-esser-worklet';
import {
  EQ_FREQUENCIES,
  effectivePreamp,
  hasGain,
  webAudioQ
} from './eq-profiles';
import { createMicrophoneGainWorklet } from './microphone-gain-worklet';
export { normalizeVoiceEffects, type TVoiceEffects } from '@sharkord/shared';
export { EQ_FREQUENCIES } from './eq-profiles';
export type { TEqBand } from './eq-profiles';
const KEY = 'vibekord.voice-effects.v1';
const load = () => {
  try {
    return normalizeVoiceEffects(
      JSON.parse(localStorage.getItem(KEY) ?? 'null')
    );
  } catch {
    return createDefaultVoiceEffects();
  }
};
let settings = load();
let globalSettings: TVoiceEffects | null = null;
const listeners = new Set<() => void>();
export const voiceEffectsStore = {
  getSnapshot: () => globalSettings ?? settings,
  getLocalSnapshot: () => settings,
  setGlobal: (value: TVoiceEffects | null) => {
    const next = value === null ? null : normalizeVoiceEffects(value);
    if (JSON.stringify(globalSettings) === JSON.stringify(next)) return;
    globalSettings = next;
    listeners.forEach((listener) => listener());
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  set: (next: TVoiceEffects) => {
    if (globalSettings) return;
    settings = normalizeVoiceEffects(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* session only */
    }
    listeners.forEach((listener) => listener());
  },
  reset: () => voiceEffectsStore.set(createDefaultVoiceEffects())
};
export const dbToLinear = (db: number) => Math.pow(10, db / 20);

export const createVoiceEffects = (
  ctx: AudioContext,
  stream: MediaStream,
  onClipping: (clipping: boolean) => void,
  onGainAvailability: (available: boolean) => void,
  channels: number
) => {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const eq = EQ_FREQUENCIES.map(() => {
    const node = ctx.createBiquadFilter();
    node.type = 'peaking';
    return node;
  });
  const eqPreamp = ctx.createGain();
  const gain = ctx.createGain();
  const compressor = ctx.createDynamicsCompressor();
  compressor.knee.value = 6;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.12;
  const peak = ctx.createDynamicsCompressor();
  peak.knee.value = 0;
  peak.ratio.value = 20;
  peak.attack.value = 0.003;
  peak.release.value = 0.08;
  const guard = ctx.createWaveShaper();
  const nodes: AudioNode[] = [
    input,
    eqPreamp,
    ...eq,
    gain,
    compressor,
    peak,
    guard,
    output
  ];
  let routing = '';
  let ceiling = 0;
  let deEsser: AudioWorkletNode | undefined;
  let deEsserRequested = false;
  let microphoneGain: AudioWorkletNode | undefined;
  let rawInput: MediaStreamAudioSourceNode | undefined;
  let browserGainOff = false;
  let disposed = false;
  const targets = new WeakMap<AudioParam, number>();
  const ramp = (param: AudioParam, value: number) => {
    if (targets.get(param) === value) return;

    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, 0.015);
    targets.set(param, value);
  };
  const apply = () => {
    const s = voiceEffectsStore.getSnapshot();
    if (s.deEsserDb > 0 && !deEsserRequested) {
      deEsserRequested = true;
      createDeEsserWorklet(ctx, channels)
        .then((node) => {
          if (disposed) return;
          deEsser = node;
          node.addEventListener(
            'processorerror',
            () => {
              node.disconnect();
              deEsser = undefined;
              if (!disposed) apply();
            },
            { once: true }
          );
          apply();
        })
        .catch((error) => console.warn('De-esser unavailable:', error));
    }
    const reduction = deEsser?.parameters.get('reductionDb');
    if (reduction) reduction.value = s.deEsserDb;
    const adaptiveGain = microphoneGain?.parameters.get('enabled');
    if (adaptiveGain)
      adaptiveGain.value = Number(s.adaptiveGain && browserGainOff);
    const deEsserEnabled = !!deEsser && s.deEsserDb > 0;
    eq.forEach((node, i) => {
      const band = s.bands[i]!;
      if (node.type !== band.type) {
        node.type = band.type;
        node.Q.cancelScheduledValues(ctx.currentTime);
        node.Q.value = webAudioQ(band);
        targets.delete(node.Q);
      }
      ramp(node.frequency, band.frequency);
      ramp(node.Q, webAudioQ(band));
      ramp(node.gain, hasGain(band.type) ? band.gain : 0);
    });
    ramp(eqPreamp.gain, dbToLinear(effectivePreamp(s)));
    ramp(gain.gain, dbToLinear(s.gainDb));
    ramp(compressor.threshold, s.thresholdDb);
    ramp(compressor.ratio, s.ratio);
    ramp(peak.threshold, Math.max(-100, s.ceilingDb - 2));
    if (ceiling !== s.ceilingDb) {
      ceiling = s.ceilingDb;
      // WaveShaper clamps its input to [-1, 1]. This curve provides
      // a hard sample-peak ceiling, not a true-peak ceiling.
      const limit = dbToLinear(ceiling);
      const curve = new Float32Array(4097);
      for (let i = 0; i < curve.length; i++) {
        const x = (2 * i) / (curve.length - 1) - 1;
        curve[i] = Math.max(-limit, Math.min(limit, x));
      }
      guard.curve = curve;
    }
    const next = `${deEsserEnabled}:${!!microphoneGain}:${s.eqEnabled}:${s.compressorEnabled}:${s.limiterEnabled}`;
    if (next !== routing) {
      // Never disconnect output: its downstream destination stays attached.
      for (const node of nodes.slice(0, -1)) node.disconnect();
      deEsser?.disconnect();
      microphoneGain?.disconnect();
      const path: AudioNode[] = [input];
      if (deEsser && deEsserEnabled) path.push(deEsser);
      if (s.eqEnabled) path.push(eqPreamp, ...eq);
      path.push(gain);
      if (microphoneGain) path.push(microphoneGain);
      if (s.compressorEnabled) path.push(compressor);
      if (s.limiterEnabled) path.push(peak, guard);
      path.push(output);
      for (let i = 0; i < path.length - 1; i++) path[i]!.connect(path[i + 1]!);
      routing = next;
    }
  };
  apply();
  const unsubscribe = voiceEffectsStore.subscribe(apply);
  const releaseGain = () => {
    rawInput?.disconnect();
    microphoneGain?.disconnect();
    microphoneGain?.port.close();
    microphoneGain = undefined;
  };
  createMicrophoneGainWorklet(ctx, channels)
    .then((node) => {
      if (disposed) {
        node.port.close();
        return;
      }
      microphoneGain = node;
      // input one is used for diagnostics only and never mixed into the send path
      rawInput = ctx.createMediaStreamSource(stream);
      rawInput.connect(node, 0, 1);
      node.port.onmessage = ({ data }) => {
        if (!disposed && typeof data?.clipping === 'boolean')
          onClipping(data.clipping);
      };
      node.addEventListener(
        'processorerror',
        () => {
          releaseGain();
          if (disposed) return;
          onClipping(false);
          apply();
          onGainAvailability(false);
        },
        { once: true }
      );
      apply();
      onGainAvailability(true);
    })
    .catch((error) => {
      releaseGain();
      if (!disposed) apply();
      console.warn('Microphone gain unavailable:', error);
    });
  const setBrowserGainOff = (off: boolean) => {
    if (browserGainOff === off) return;
    browserGainOff = off;
    apply();
  };
  return {
    input,
    output,
    setBrowserGainOff,
    dispose: () => {
      disposed = true;
      unsubscribe();
      deEsser?.disconnect();
      releaseGain();
      nodes.forEach((node) => node.disconnect());
    }
  };
};
