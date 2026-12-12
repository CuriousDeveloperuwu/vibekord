import { NoiseSuppression } from '@/types';
import { toast } from 'sonner';
import { createMicrophoneAudioContext } from './microphone-context';
import {
  microphoneDspStore,
  type TMicrophoneDspEngine,
  type TMicrophoneDspScope
} from './microphone-dsp-status';
import { createRnnoiseNode } from './rnnoise-worklet';
import { createVoiceEffects, voiceEffectsStore } from './voice-effects';
import { applyOptionalCapturePreferences, readEchoCancellation, speechCleanupLimits, type TCaptureDspSettings } from './speech-cleanup';

export type { TCaptureDspSettings } from './speech-cleanup';
const engineFor = (mode: NoiseSuppression): TMicrophoneDspEngine =>
  mode === NoiseSuppression.NONE ? 'none' :
  mode === NoiseSuppression.STANDARD ? 'browser' :
  mode === NoiseSuppression.RNNOISE ? 'rnnoise' : 'deep';

// One stable 48 kHz track. Mode changes and fallback are serialized; a newer
// request immediately disconnects the old route and invalidates pending work.
const createDeepFilterNetChain = async (
  stream: MediaStream,
  requested: NoiseSuppression,
  scope: TMicrophoneDspScope,
  initialCapture?: TCaptureDspSettings
) => {
  const status = microphoneDspStore(scope).begin();
  const rawTrack = stream.getAudioTracks()[0];
  let ctx: AudioContext | undefined;
  let outputTrack: MediaStreamTrack | undefined;
  let disposeActive: (() => void) | undefined;
  let disposeEffects: (() => void) | undefined;
  let active: TMicrophoneDspEngine | undefined;
  let finished = false;
  let captureWatch: ReturnType<typeof setInterval> | undefined;
  let removeRawListener: (() => void) | undefined;
  let preferred = engineFor(requested);
  let capture = initialCapture;
  let strongCleanup = voiceEffectsStore.getSnapshot().strongCleanup;
  let unsubscribeCleanup: (() => void) | undefined;
  let epoch = 0;
  let queue = Promise.resolve();

  const disconnectActive = () => {
    if (captureWatch !== undefined) clearInterval(captureWatch);
    captureWatch = undefined;
    active = undefined;
    const dispose = disposeActive;
    disposeActive = undefined;
    try { dispose?.(); } catch (error) { console.warn('DSP cleanup failed:', error); }
  };
  const cleanup = () => {
    if (finished) return;
    finished = true;
    epoch++;
    disconnectActive();
    unsubscribeCleanup?.();
    try { disposeEffects?.(); } catch (error) { console.warn('Voice effects cleanup failed:', error); }
    removeRawListener?.();
    outputTrack?.stop();
    status.clear();
  };
  const fail = (error: unknown) => {
    disconnectActive();
    status.update({ phase: 'failed', sampleRate: ctx?.sampleRate });
    console.error('Microphone DSP failed:', error);
    if (status.isCurrent()) toast.error('Noise suppression failed. Microphone unavailable.');
  };

  try {
    if (!rawTrack || rawTrack.readyState !== 'live') throw new Error('No live microphone track');
    const context = createMicrophoneAudioContext();
    ctx = context;
    const source = context.createMediaStreamSource(stream);
    const destination = context.createMediaStreamDestination();
    destination.channelCount = 1;
    outputTrack = destination.stream.getAudioTracks()[0];
    if (!outputTrack) throw new Error('No processed microphone track');
    const effects = createVoiceEffects(context);
    disposeEffects = effects.dispose;
    effects.output.connect(destination);

    const isLive = () => !finished && status.isCurrent() &&
      context.state !== 'closed' && rawTrack.readyState === 'live';
    const current = (token: number) => isLive() && token === epoch;
    const ensureCurrent = (token: number) => {
      if (!current(token)) throw new Error('DSP request superseded');
    };
    const reportActive = () => {
      if (!active || !isLive()) return;
      status.update({
        phase: context.state === 'running' ? 'active' : 'paused',
        engine: active, sampleRate: context.sampleRate,
        inputSampleRate: rawTrack.getSettings().sampleRate,
        fallback: active !== preferred,
        echoCancellation: readEchoCancellation(rawTrack),
        echoCancellationRequested: capture?.echoCancellation,
        strongCleanup: active === 'deep' && strongCleanup
      });
    };
    const onRawEnded = () => {
      fail(new Error('Microphone track ended'));
      cleanup();
      if (context.state !== 'closed') void context.close().catch(() => undefined);
    };
    rawTrack.addEventListener('ended', onRawEnded);
    removeRawListener = () => rawTrack.removeEventListener('ended', onRawEnded);
    context.addEventListener('statechange', () => {
      if (context.state === 'closed') cleanup();
      else reportActive();
    });

    const connect = (token: number, engine: TMicrophoneDspEngine, node?: AudioNode, dispose?: () => void) => {
      ensureCurrent(token);
      disposeActive = () => {
        try { source.disconnect(); } finally { dispose?.(); }
      };
      try {
        if (node) source.connect(node).connect(effects.input);
        else source.connect(effects.input);
        active = engine;
        reportActive();
        captureWatch = setInterval(() => {
          if (!current(token)) return;
          const browserNs = rawTrack.getSettings().noiseSuppression;
          if (engine === 'browser' ? browserNs !== true : browserNs === true) {
            fail(new Error('Browser noise suppression setting changed unexpectedly'));
            return;
          }
          reportActive();
        }, 500);
        if (engine !== preferred) toast.warning(`Noise suppression fallback: ${engine === 'rnnoise' ? 'RNNoise' : 'WebRTC'}`);
      } catch (error) {
        disconnectActive();
        throw error;
      }
    };
    const configureBrowser = async (token: number, enable: boolean, options?: TCaptureDspSettings) => {
      ensureCurrent(token);
      const actual = rawTrack.getSettings();
      const changes: MediaTrackConstraints = {};
      if (actual.noiseSuppression !== enable && (enable || actual.noiseSuppression === true)) {
        changes.noiseSuppression = { exact: enable };
      }
      if (Object.keys(changes).length) {
        await rawTrack.applyConstraints({ ...rawTrack.getConstraints(), ...changes });
      }
      ensureCurrent(token);
      if (options) await applyOptionalCapturePreferences(rawTrack, options, () => ensureCurrent(token));
      ensureCurrent(token);
      const applied = rawTrack.getSettings().noiseSuppression;
      if (enable ? applied !== true : applied === true) throw new Error('Browser noise suppression setting was not applied');
    };
    const useBrowser = async (token: number) => {
      await configureBrowser(token, true, capture);
      connect(token, 'browser');
    };
    const useRnnoise = async (token: number) => {
      const node = await createRnnoiseNode(context);
      const dispose = () => { node.disconnect(); node.port.close(); };
      if (!current(token)) { dispose(); ensureCurrent(token); }
      node.addEventListener('processorerror', (event) => {
        if (current(token) && active === 'rnnoise') runtimeFallback(event, true);
      });
      connect(token, 'rnnoise', node, dispose);
    };
    const useDeep = async (token: number) => {
      const { createDeepFilterNetAudioWorklet } = await import('@workadventure/noise-suppression/deepfilternet');
      ensureCurrent(token);
      const worklet = await createDeepFilterNetAudioWorklet(context, {
        bypassUntilReady: false, readyTimeoutMs: 15000,
        ...speechCleanupLimits(strongCleanup),
        pauseGateLookaheadFrames: 1, maxLoad: 0.7,
        onOverload: (load) => {
          if (current(token) && active === 'deep') runtimeFallback(load);
        }
      });
      let connected = false;
      let disposed = false;
      const dispose = () => { if (!disposed) { disposed = true; worklet.dispose(); } };
      try {
        await worklet.ready;
        ensureCurrent(token);
        worklet.node.addEventListener('processorerror', (event) => {
          if (current(token) && active === 'deep') runtimeFallback(event);
        });
        connect(token, 'deep', worklet.node, dispose);
        connected = true;
      } finally {
        if (!connected) dispose();
      }
    };
    const fallback = async (token: number, skipRnnoise: boolean) => {
      if (!skipRnnoise && current(token)) {
        try {
          await configureBrowser(token, false, capture);
          await useRnnoise(token);
          return;
        }
        catch (error) { if (current(token)) console.warn('RNNoise fallback failed:', error); }
      }
      if (current(token)) await useBrowser(token);
    };
    const schedule = (operation: (token: number) => Promise<void>) => {
      if (!isLive()) return Promise.resolve();
      const token = ++epoch;
      disconnectActive();
      status.update({ phase: 'switching', sampleRate: context.sampleRate });
      queue = queue.catch(() => undefined).then(async () => {
        if (!current(token)) return;
        try { await operation(token); }
        catch (error) { if (current(token)) fail(error); }
      });
      return queue;
    };
    const runtimeFallback = (reason: unknown, skipRnnoise = false) => {
      console.warn('Noise suppression engine failed:', reason);
      void schedule((token) => fallback(token, skipRnnoise));
    };
    const activate = async (token: number) => {
      const target = preferred;
      if (target === 'browser') { await useBrowser(token); return; }
      try {
        await configureBrowser(token, false, capture);
        if (target === 'none') { connect(token, 'none'); return; }
        if (target === 'rnnoise') await useRnnoise(token);
        else await useDeep(token);
      } catch (error) {
        if (!current(token)) return;
        if (target === 'none') throw error;
        console.warn('Requested DSP failed:', error);
        await fallback(token, target === 'rnnoise');
      }
    };
    const updateSettings = (mode: NoiseSuppression, options?: TCaptureDspSettings) => {
      const target = engineFor(mode);
      if (target === preferred && options?.autoGainControl === capture?.autoGainControl &&
          options?.echoCancellation === capture?.echoCancellation && active) return queue;
      preferred = target;
      capture = options;
      return schedule(activate);
    };
    unsubscribeCleanup = voiceEffectsStore.subscribe(() => {
      const next = voiceEffectsStore.getSnapshot().strongCleanup;
      if (next === strongCleanup) return;
      strongCleanup = next;
      // Only DeepFilterNet consumes these options. Never add a second denoiser.
      if (preferred === 'deep') void schedule(activate);
    });
    await context.resume();
    if (!isLive()) throw new Error('Microphone capture ended');
    await schedule(activate);
    if (!isLive()) throw new Error('Microphone capture ended');
    return { outputTrack, contexts: [context], updateSettings };
  } catch (error) {
    if (status.isCurrent()) fail(error);
    cleanup();
    if (ctx && ctx.state !== 'closed') await ctx.close().catch(() => undefined);
    throw error;
  }
};
export { createDeepFilterNetChain };
