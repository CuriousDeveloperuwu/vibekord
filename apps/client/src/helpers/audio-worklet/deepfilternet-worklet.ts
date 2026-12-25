import { NoiseSuppression } from '@/types';
import { toast } from 'sonner';
import { createDspOverloadRecovery } from './dsp-overload-recovery';
import { createMicrophoneAudioContext } from './microphone-context';
import {
  microphoneDspStore,
  type TMicrophoneDspEngine,
  type TMicrophoneDspScope,
  type TMicrophoneFallbackReason,
  type TMicrophoneProcessingLoad
} from './microphone-dsp-status';
import {
  createNoiseGateWorkletNode,
  getNoiseGateWorkletAvailabilitySnapshot,
  markNoiseGateWorkletUnavailable,
  postNoiseGateWorkletConfig
} from './noise-gate-worklet';
import { createRnnoiseNode } from './rnnoise-worklet';
import {
  applyOptionalCapturePreferences,
  readEchoCancellation,
  speechCleanupLimits,
  type TCaptureDspSettings
} from './speech-cleanup';
import { createVoiceEffects, voiceEffectsStore } from './voice-effects';

export type TGateConfig = Parameters<typeof createNoiseGateWorkletNode>[1];
export type { TCaptureDspSettings } from './speech-cleanup';
export { createDeepFilterNetChain };
const engineFor = (mode: NoiseSuppression): TMicrophoneDspEngine =>
  mode === NoiseSuppression.NONE
    ? 'none'
    : mode === NoiseSuppression.STANDARD
      ? 'browser'
      : mode === NoiseSuppression.RNNOISE
        ? 'rnnoise'
        : 'deep';

// One stable 48 kHz track. Mode changes and fallback are serialized; a newer
// request immediately disconnects the old route and invalidates pending work.
const createDeepFilterNetChain = async (
  stream: MediaStream,
  requested: NoiseSuppression,
  scope: TMicrophoneDspScope,
  initialCapture?: TCaptureDspSettings,
  initialGate?: TGateConfig,
  stereo = false
) => {
  const channels = stereo ? 2 : 1;
  let preferred = engineFor(requested);
  const status = microphoneDspStore(scope).begin(preferred);
  const rawTrack = stream.getAudioTracks()[0];
  const performanceRecovery = createDspOverloadRecovery();
  let overloadLoad: number | undefined;
  let fallbackReason: TMicrophoneFallbackReason | undefined;
  let processingLoad: TMicrophoneProcessingLoad | undefined;
  let ctx: AudioContext | undefined;
  let outputTrack: MediaStreamTrack | undefined;
  let disposeActive: (() => void) | undefined;
  let gate: AudioWorkletNode | undefined;
  let disposeEffects: (() => void) | undefined;
  let active: TMicrophoneDspEngine | undefined;
  let finished = false;
  let captureWatch: ReturnType<typeof setInterval> | undefined;
  let removeRawListener: (() => void) | undefined;
  let capture = initialCapture;
  let strongCleanup = voiceEffectsStore.getSnapshot().strongCleanup;
  let adaptiveGain = voiceEffectsStore.getSnapshot().adaptiveGain;
  let adaptiveGainAvailable = false;
  let unsubscribeCleanup: (() => void) | undefined;
  let epoch = 0;
  let queue = Promise.resolve();

  const disconnectActive = () => {
    if (captureWatch !== undefined) clearInterval(captureWatch);
    captureWatch = undefined;
    active = undefined;
    const dispose = disposeActive;
    disposeActive = undefined;
    try {
      dispose?.();
    } catch (error) {
      console.warn('DSP cleanup failed:', error);
    }
  };
  const cleanup = () => {
    if (finished) return;
    finished = true;
    epoch++;
    disconnectActive();
    unsubscribeCleanup?.();
    try {
      gate?.disconnect();
      gate?.port.close();
      gate = undefined;
      disposeEffects?.();
    } catch (error) {
      console.warn('Voice effects cleanup failed:', error);
    }
    removeRawListener?.();
    outputTrack?.stop();
    status.clear();
  };
  const fail = (error: unknown) => {
    disconnectActive();
    status.update({
      phase: 'failed',
      sampleRate: ctx?.sampleRate,
      inputSampleRate: rawTrack?.getSettings().sampleRate,
      requestedEngine: preferred,
      fallbackReason,
      overloadLoad
    });
    console.error('Microphone DSP failed:', error);
    if (status.isCurrent())
      toast.error('Noise suppression failed. Microphone unavailable.');
  };

  try {
    if (!rawTrack || rawTrack.readyState !== 'live')
      throw new Error('No live microphone track');
    const context = createMicrophoneAudioContext();
    ctx = context;
    const source = context.createMediaStreamSource(stream);
    const destination = context.createMediaStreamDestination();
    destination.channelCount = channels;
    // the speech models are mono, so they get a mix of both inputs
    const engineInput = context.createGain();
    engineInput.channelCount = 1;
    engineInput.channelCountMode = 'explicit';
    outputTrack = destination.stream.getAudioTracks()[0];
    if (!outputTrack) throw new Error('No processed microphone track');
    let clipping = false;
    const effects = createVoiceEffects(
      context,
      stream,
      (detected) => {
        clipping = detected;
        reportActive();
      },
      (available) => {
        adaptiveGainAvailable = available;
        if (adaptiveGain) schedule(activate);
      },
      channels
    );
    disposeEffects = effects.dispose;
    const bypassGate = () => {
      if (gate) {
        try {
          effects.output.disconnect(gate);
        } catch {
          /* disconnected */
        }
        gate.disconnect();
        gate.port.close();
        gate = undefined;
      }
      effects.output.connect(destination);
    };
    const updateGate = (config: TGateConfig) => {
      if (gate && !finished) postNoiseGateWorkletConfig(gate, config);
    };

    const isLive = () =>
      !finished &&
      status.isCurrent() &&
      context.state !== 'closed' &&
      rawTrack.readyState === 'live';
    const current = (token: number) => isLive() && token === epoch;
    const ensureCurrent = (token: number) => {
      if (!current(token)) throw new Error('DSP request superseded');
    };
    const reportActive = () => {
      if (!active || !isLive()) return;
      const settings = rawTrack.getSettings();
      effects.setBrowserGainOff(settings.autoGainControl === false);
      status.update({
        phase: context.state === 'running' ? 'active' : 'paused',
        engine: active,
        requestedEngine: preferred,
        sampleRate: context.sampleRate,
        inputSampleRate: settings.sampleRate,
        clipping,
        overloadLoad,
        fallbackReason,
        processingLoad,
        echoCancellation: readEchoCancellation(rawTrack),
        echoCancellationRequested: capture?.echoCancellation,
        strongCleanup: active === 'deep' && strongCleanup
      });
    };
    const onRawEnded = () => {
      fail(new Error('Microphone track ended'));
      cleanup();
      if (context.state !== 'closed')
        void context.close().catch(() => undefined);
    };
    rawTrack.addEventListener('ended', onRawEnded);
    removeRawListener = () => rawTrack.removeEventListener('ended', onRawEnded);
    context.addEventListener('statechange', () => {
      if (context.state === 'closed') cleanup();
      else reportActive();
    });

    const connect = (
      token: number,
      engine: TMicrophoneDspEngine,
      node?: AudioNode,
      dispose?: () => void
    ) => {
      ensureCurrent(token);
      disposeActive = () => {
        try {
          source.disconnect();
          engineInput.disconnect();
        } finally {
          dispose?.();
        }
      };
      try {
        if (node)
          source.connect(engineInput).connect(node).connect(effects.input);
        else source.connect(effects.input);
        active = engine;
        reportActive();
        captureWatch = setInterval(() => {
          if (!current(token)) return;
          const browserNs = rawTrack.getSettings().noiseSuppression;
          if (engine === 'browser' ? browserNs !== true : browserNs === true) {
            fail(
              new Error(
                'Browser noise suppression setting changed unexpectedly'
              )
            );
            return;
          }
          reportActive();
          if (
            context.state === 'running' &&
            engine !== preferred &&
            performanceRecovery.retryWhenDue(context.currentTime * 1000)
          ) {
            overloadLoad = undefined;
            schedule(activate);
          }
        }, 500);
        if (engine !== preferred)
          toast.warning(
            `Noise suppression fallback: ${engine === 'rnnoise' ? 'RNNoise' : 'WebRTC'}`
          );
      } catch (error) {
        disconnectActive();
        throw error;
      }
    };
    const configureBrowser = async (
      token: number,
      enable: boolean,
      options?: TCaptureDspSettings
    ) => {
      ensureCurrent(token);
      const actual = rawTrack.getSettings();
      const changes: MediaTrackConstraints = {};
      if (
        actual.noiseSuppression !== enable &&
        (enable || actual.noiseSuppression === true)
      ) {
        changes.noiseSuppression = { exact: enable };
      }
      if (Object.keys(changes).length) {
        await rawTrack.applyConstraints({
          ...rawTrack.getConstraints(),
          ...changes
        });
      }
      ensureCurrent(token);
      if (options) {
        await applyOptionalCapturePreferences(
          rawTrack,
          {
            ...options,
            autoGainControl:
              options.autoGainControl &&
              !(adaptiveGain && adaptiveGainAvailable)
          },
          () => ensureCurrent(token)
        );
      }
      ensureCurrent(token);
      const applied = rawTrack.getSettings().noiseSuppression;
      if (enable ? applied !== true : applied === true)
        throw new Error('Browser noise suppression setting was not applied');
    };
    const activateBrowser = async (token: number) => {
      await configureBrowser(token, true, capture);
      connect(token, 'browser');
    };
    const activateRnnoise = async (token: number) => {
      const node = await createRnnoiseNode(context);
      const dispose = () => {
        node.disconnect();
        node.port.close();
      };
      if (!current(token)) {
        dispose();
        ensureCurrent(token);
      }
      node.addEventListener('processorerror', (event) => {
        if (current(token) && active === 'rnnoise')
          runtimeFallback(event, true);
      });
      connect(token, 'rnnoise', node, dispose);
    };
    const activateDeepFilterNet = async (token: number) => {
      const { createDeepFilterNetAudioWorklet } =
        await import('@workadventure/noise-suppression/deepfilternet');
      ensureCurrent(token);
      const worklet = await createDeepFilterNetAudioWorklet(context, {
        bypassUntilReady: false,
        readyTimeoutMs: 15000,
        ...speechCleanupLimits(strongCleanup),
        pauseGateLookaheadFrames: 1,
        maxLoad: 0.7,
        onOverload: (load) => {
          if (!current(token) || active !== 'deep') return;
          overloadLoad = load;
          fallbackReason = 'overload';
          performanceRecovery.recordOverload(context.currentTime * 1000);
          schedule((next) => fallback(next, false));
        },
        loadReportAfterMs: 10000,
        onLoadReport: ({ p95Load, frames, slowFrames }) => {
          if (!current(token) || active !== 'deep') return;
          processingLoad = { p95Load, frames, slowFrames };
          reportActive();
        }
      });
      let connected = false;
      let disposed = false;
      const dispose = () => {
        if (!disposed) {
          disposed = true;
          worklet.dispose();
        }
      };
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
          await activateRnnoise(token);
          return;
        } catch (error) {
          if (current(token)) console.warn('RNNoise fallback failed:', error);
        }
      }
      if (current(token)) await activateBrowser(token);
    };
    const schedule = (operation: (token: number) => Promise<void>) => {
      if (!isLive()) return Promise.resolve();
      const token = ++epoch;
      disconnectActive();
      processingLoad = undefined;
      status.update({
        phase: 'switching',
        sampleRate: context.sampleRate,
        requestedEngine: preferred
      });
      queue = queue
        .catch(() => undefined)
        .then(async () => {
          if (!current(token)) return;
          try {
            await operation(token);
          } catch (error) {
            if (current(token)) fail(error);
          }
        });
      return queue;
    };
    const runtimeFallback = (reason: unknown, skipRnnoise = false) => {
      console.warn('Noise suppression engine failed:', reason);
      fallbackReason ??= 'processor';
      void schedule((token) => fallback(token, skipRnnoise));
    };
    const activate = async (token: number) => {
      const target = preferred;
      if (performanceRecovery.isOverloaded()) {
        await fallback(token, false);
        return;
      }
      fallbackReason = undefined;
      if (target === 'browser') {
        try {
          await activateBrowser(token);
        } catch (error) {
          if (!current(token)) return;
          // Not every browser and device offers this processing. Another
          // engine is better than a call without a microphone.
          console.warn('Browser noise suppression unavailable:', error);
          fallbackReason = 'initialization';
          await configureBrowser(token, false, capture);
          await activateRnnoise(token);
        }
        return;
      }
      try {
        await configureBrowser(token, false, capture);
        if (target === 'none') {
          connect(token, 'none');
          return;
        }
        if (target === 'rnnoise') await activateRnnoise(token);
        else await activateDeepFilterNet(token);
      } catch (error) {
        if (!current(token)) return;
        if (target === 'none') throw error;
        console.warn('Requested DSP failed:', error);
        fallbackReason = 'initialization';
        await fallback(token, target === 'rnnoise');
      }
    };
    const updateSettings = (
      mode: NoiseSuppression,
      options?: TCaptureDspSettings
    ) => {
      const target = engineFor(mode);
      if (
        target === preferred &&
        options?.autoGainControl === capture?.autoGainControl &&
        options?.echoCancellation === capture?.echoCancellation &&
        active
      )
        return queue;
      if (target !== preferred) {
        performanceRecovery.reset();
        overloadLoad = undefined;
      }
      preferred = target;
      capture = options;
      return schedule(activate);
    };
    unsubscribeCleanup = voiceEffectsStore.subscribe(() => {
      const settings = voiceEffectsStore.getSnapshot();
      const gainChanged = settings.adaptiveGain !== adaptiveGain;
      const cleanupChanged = settings.strongCleanup !== strongCleanup;
      adaptiveGain = settings.adaptiveGain;
      strongCleanup = settings.strongCleanup;
      if (gainChanged || (cleanupChanged && preferred === 'deep')) {
        schedule(activate);
      }
    });
    if (initialGate && getNoiseGateWorkletAvailabilitySnapshot().available) {
      try {
        gate = await createNoiseGateWorkletNode(context, initialGate, channels);
        gate.onprocessorerror = () => {
          markNoiseGateWorkletUnavailable('Noise gate processor failed.');
          if (!finished) bypassGate();
        };
        effects.output.connect(gate);
        gate.connect(destination);
      } catch {
        markNoiseGateWorkletUnavailable(
          'Failed to initialize the noise gate audio processor.'
        );
        bypassGate();
      }
    } else effects.output.connect(destination);
    await context.resume();
    if (!isLive()) throw new Error('Microphone capture ended');
    await schedule(activate);
    if (!isLive()) throw new Error('Microphone capture ended');
    if (!active) throw new Error('Microphone DSP failed to initialize');
    return { outputTrack, contexts: [context], updateSettings, updateGate };
  } catch (error) {
    if (status.isCurrent()) fail(error);
    cleanup();
    if (ctx && ctx.state !== 'closed') await ctx.close().catch(() => undefined);
    throw error;
  }
};
