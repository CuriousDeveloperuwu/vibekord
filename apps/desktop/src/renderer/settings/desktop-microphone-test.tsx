import type {
  TGlobalDeviceSettings,
  TMicrophoneCalibration
} from '@sharkord/shared';
import {
  Button,
  MicrophoneCalibration,
  MicrophoneLevelMeter,
  MicrophoneTestStatus,
  noiseModeLabel,
  Switch
} from '@sharkord/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { localDeviceId } from './use-local-media-devices';

type Capture = {
  stream: MediaStream;
  context: AudioContext;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
  monitor: GainNode;
};
const closeCapture = (capture: Capture | null) => {
  if (!capture) return;
  capture.stream.getTracks().forEach((track) => track.stop());
  void capture.context.close().catch(() => undefined);
};

export const DesktopMicrophoneTest = ({
  devices,
  microphone,
  playback,
  settings,
  gainDb,
  onCalibration,
  onThresholdChange,
  onDevicesChanged
}: {
  devices: MediaDeviceInfo[];
  microphone: string | null;
  playback: string | null;
  settings: TGlobalDeviceSettings;
  onThresholdChange: (value: number) => void;
  onDevicesChanged: () => Promise<void>;
  gainDb: number;
  onCalibration: (value: TMicrophoneCalibration) => void;
}) => {
  const { t } = useTranslation();
  const capture = useRef<Capture | null>(null);
  const generation = useRef(0);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [testing, setTesting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [listen, setListen] = useState(false);
  const [error, setError] = useState('');
  const [noiseSuppression, setNoiseSuppression] = useState<boolean>();
  const [sampleRate, setSampleRate] = useState<number>();
  const [clipping, setClipping] = useState(false);
  const lastClip = useRef(-Infinity);
  const stop = useCallback(() => {
    generation.current++;
    closeCapture(capture.current);
    capture.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.srcObject = null;
    }
    lastClip.current = -Infinity;
    setClipping(false);
    setTesting(false);
    setStarting(false);
    setListen(false);
  }, []);
  const micId = localDeviceId(devices, 'audioinput', microphone);
  const outputId = localDeviceId(devices, 'audiooutput', playback);
  // A selected device or capture-processing change invalidates the running test.
  // Do not restart a microphone without a deliberate user action.
  useEffect(() => {
    stop();
  }, [
    microphone,
    playback,
    settings.echoCancellation,
    settings.autoGainControl,
    settings.noiseSuppression,
    stop
  ]);
  useEffect(
    () => () => {
      generation.current++;
      closeCapture(capture.current);
      capture.current = null;
    },
    []
  );
  useEffect(() => {
    if (!testing) return;
    const refresh = () => {
      const tracks = capture.current?.stream.getAudioTracks();
      const actual = tracks?.[0]?.getSettings();
      setNoiseSuppression(actual?.noiseSuppression);
      setSampleRate(actual?.sampleRate);
      setClipping(performance.now() - lastClip.current < 750);
    };
    refresh();
    const timer = window.setInterval(refresh, 500);
    return () => window.clearInterval(timer);
  }, [testing]);
  const start = async () => {
    if (starting || testing) return;
    const request = ++generation.current;
    setStarting(true);
    setError('');
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    try {
      // Request permission once, resolve the label again after it becomes visible.
      // Stop any preliminary capture before opening the explicitly selected device.
      const constraints = (deviceId: string): MediaStreamConstraints => ({
        audio: {
          ...(deviceId === 'default' ? {} : { deviceId: { exact: deviceId } }),
          channelCount: 1,
          sampleRate: { ideal: 48000 },
          echoCancellation: settings.echoCancellation,
          autoGainControl: settings.autoGainControl,
          noiseSuppression: settings.noiseSuppression === 'standard'
        },
        video: false
      });
      stream = await navigator.mediaDevices.getUserMedia(constraints(micId));
      if (request !== generation.current) return;
      const listed = await navigator.mediaDevices.enumerateDevices();
      if (request !== generation.current) return;
      const resolved = localDeviceId(listed, 'audioinput', microphone);
      if (resolved !== 'default' && resolved !== micId) {
        stream.getTracks().forEach((track) => track.stop());
        stream = await navigator.mediaDevices.getUserMedia(
          constraints(resolved)
        );
        if (request !== generation.current) return;
      }
      await onDevicesChanged();
      if (request !== generation.current) return;
      context = new AudioContext({ sampleRate: 48000 });
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      const monitor = context.createGain();
      monitor.gain.value = 0;
      const output = context.createMediaStreamDestination();
      context
        .createMediaStreamSource(stream)
        .connect(analyser)
        .connect(monitor)
        .connect(output);
      // Silent output to the context destination keeps analyser processing live.
      const silent = context.createGain();
      silent.gain.value = 0;
      analyser.connect(silent).connect(context.destination);
      await context.resume();
      if (request !== generation.current) return;
      const current = {
        stream,
        context,
        analyser,
        samples: new Float32Array(analyser.fftSize),
        monitor
      };
      capture.current = current;
      stream = undefined;
      context = undefined;
      if (audioRef.current) audioRef.current.srcObject = output.stream;
      for (const track of current.stream.getAudioTracks())
        track.addEventListener(
          'ended',
          () => {
            if (capture.current === current) {
              stop();
              setError(t('micStatus.disconnected'));
            }
          },
          { once: true }
        );
      setTesting(true);
    } catch {
      if (request === generation.current) setError(t('micStatus.testFailed'));
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
      if (context) void context.close().catch(() => undefined);
      if (request === generation.current) setStarting(false);
    }
  };
  const snapshot = useCallback(() => {
    const c = capture.current;
    if (!c) return 0;
    c.analyser.getFloatTimeDomainData(c.samples);
    let energy = 0;
    let clipped = false;
    for (const sample of c.samples) {
      energy += sample * sample;
      if (Math.abs(sample) >= 0.999) clipped = true;
    }
    if (clipped) lastClip.current = performance.now();
    const db =
      20 * Math.log10(Math.max(1e-8, Math.sqrt(energy / c.samples.length)));
    return ((Math.max(-70, Math.min(0, db)) + 70) / 70) * 100;
  }, []);
  const toggleListen = async (enabled: boolean) => {
    const c = capture.current;
    const audio = audioRef.current;
    if (!c || !audio) return;
    if (!enabled) {
      c.monitor.gain.value = 0;
      audio.pause();
      setListen(false);
      return;
    }
    try {
      // Do not silently use the wrong output or start a monitor after a stop.
      if (typeof audio.setSinkId === 'function')
        await audio.setSinkId(outputId === 'default' ? '' : outputId);
      else if (outputId !== 'default')
        throw new Error('Output device unavailable');
      if (capture.current !== c) return;
      await audio.play();
      if (capture.current !== c) {
        audio.pause();
        return;
      }
      c.monitor.gain.value = 1;
      setListen(true);
      setError('');
    } catch {
      if (capture.current === c) setError(t('micStatus.playbackFailed'));
    }
  };
  let active: string | undefined;
  if (noiseSuppression !== undefined) {
    active = noiseModeLabel(
      noiseSuppression ? 'standard' : 'none',
      t('noiseSuppressionNone')
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{t('micStatus.level')}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => (testing || starting ? stop() : start())}
        >
          {testing || starting ? t('stopTestBtn') : t('startTestBtn')}
        </Button>
      </div>
      <MicrophoneLevelMeter
        isTesting={testing}
        noiseGateEnabled={settings.noiseGateEnabled}
        noiseGateThresholdDb={settings.noiseGateThresholdDb}
        onThresholdChange={onThresholdChange}
        getAudioLevelSnapshot={snapshot}
      />
      <MicrophoneCalibration
        microphoneId={micId}
        disabled={testing || starting || (!!microphone && micId === 'default')}
        current={{
          gainDb,
          noiseGateThresholdDb: settings.noiseGateThresholdDb
        }}
        onApply={onCalibration}
        labels={{
          start: t('micCalibration.start'),
          quiet: t('micCalibration.quiet'),
          speech: t('micCalibration.speech'),
          failed: t('micCalibration.failed'),
          apply: t('micCalibration.apply'),
          undo: t('micCalibration.undo'),
          cancel: t('cancel'),
          result: (value) => t('micCalibration.result', value)
        }}
      />
      {testing && (
        <>
          <MicrophoneTestStatus
            labels={{
              requested: t('micStatus.requested'),
              active: t('micStatus.active'),
              inputRate: t('micStatus.inputRate'),
              contextRate: t('micStatus.contextRate'),
              unknown: t('micStatus.unknown')
            }}
            requested={noiseModeLabel(
              settings.noiseSuppression,
              t('noiseSuppressionNone')
            )}
            active={active}
            inputSampleRate={sampleRate}
            contextSampleRate={capture.current?.context.sampleRate}
          />
          {clipping && (
            <p className="text-xs" role="status">
              {t('microphoneClipping')}
            </p>
          )}
          <div className="flex items-center justify-between gap-2 text-sm">
            <span>{t('micStatus.listen')}</span>
            <Switch
              aria-label={t('micStatus.listen')}
              checked={listen}
              onCheckedChange={toggleListen}
            />
          </div>
        </>
      )}
      <audio ref={audioRef} hidden />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
};
