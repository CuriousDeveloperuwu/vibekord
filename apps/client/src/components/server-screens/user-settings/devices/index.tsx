import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import { HotkeyBindGroup } from '@/components/hotkey-input/hotkey-bind-group';
import { MicrophoneDiagnostics } from '@/components/microphone-diagnostics';
import { ResolutionFpsControl } from '@/components/resolution-fps-control';
import { useSettingsForm } from '@/components/server-screens/settings-shell/use-settings-form';
import { getVoiceControlsBridge } from '@/components/voice-provider/controls-bridge';
import { useHotkeysEnabled } from '@/features/app/hooks';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { useOwnVoiceState } from '@/features/server/voice/hooks';
import {
  AUDIO_BITRATES_KBPS,
  MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
} from '@/helpers/audio-gate';
import { testMicDspStatus } from '@/helpers/audio-worklet/microphone-dsp-status';
import {
  getNoiseGateWorkletAvailabilitySnapshot,
  subscribeNoiseGateWorkletAvailability
} from '@/helpers/audio-worklet/noise-gate-worklet';
import { voiceEffectsStore } from '@/helpers/audio-worklet/voice-effects';
import { getDesktopApi } from '@/helpers/desktop-api';
import { CoreHotkeyAction } from '@/lib/hotkeys/actions';
import { NoiseSuppression, Resolution, type TDeviceSettings } from '@/types';
import type { TMicrophoneCalibration } from '@sharkord/shared';
import {
  Alert,
  AlertDescription,
  Button,
  Group,
  LoadingCard,
  MicrophoneCalibration,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  SettingsSection,
  Switch,
  Tooltip,
  VoiceCaptureSettings,
  type TNoiseMode
} from '@sharkord/ui';
import { Info } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { exportMediaPreferences } from './export-media-preferences';
import { useMicrophoneTest } from './hooks/use-microphone-test';
import { useWebcamTest } from './hooks/use-webcam-test';
import { MicModeGroup } from './mic-mode-group';
import { MicrophoneTestLevelBar } from './microphone-test-level-bar';
import { SupressionHelp } from './supression-help';
import {
  MicrophoneMonitorSwitch,
  VoiceEffectsSettings
} from './voice-effects-settings';

const DEFAULT_NAME = 'default';

const Devices = memo(() => {
  const { t } = useTranslation('settings');
  const currentVoiceChannelId = useCurrentVoiceChannelId();
  const ownVoiceState = useOwnVoiceState();
  const hotkeysEnabled = useHotkeysEnabled();
  const {
    devices,
    globalMedia,
    saveDevices,
    loading: devicesLoading,
    inputDevices,
    playbackDevices,
    videoDevices,
    loadDevices
  } = useDevices();
  const desktopApi = getDesktopApi();
  const microphoneManaged = !!globalMedia;
  const playbackManaged = !!globalMedia;
  const webcamManaged = !!globalMedia;
  const openDesktopMedia = useCallback(() => {
    void desktopApi
      ?.openMediaSettings?.()
      .catch(() => toast.error('Could not open desktop media settings.'));
  }, [desktopApi]);
  const exportLocalMedia = useCallback(() => {
    try {
      exportMediaPreferences(
        devices,
        inputDevices,
        playbackDevices,
        videoDevices
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Media settings export failed.'
      );
    }
  }, [devices, inputDevices, playbackDevices, videoDevices]);
  const onSave = useCallback(
    async (values: TDeviceSettings) => saveDevices(values),
    [saveDevices]
  );
  const { values, onChange, reset } = useSettingsForm<TDeviceSettings>({
    initialValues: devices,
    onSave,
    successMessage: t('deviceSettingsSaved'),
    errorMessage: t('failedSaveDeviceSettings')
  });
  const voiceEffects = useSyncExternalStore(
    voiceEffectsStore.subscribe,
    voiceEffectsStore.getSnapshot,
    voiceEffectsStore.getSnapshot
  );
  const applyCalibration = useCallback(
    ({ gainDb, noiseGateThresholdDb }: TMicrophoneCalibration) => {
      onChange('noiseGateThresholdDb', noiseGateThresholdDb);
      voiceEffectsStore.set({ ...voiceEffectsStore.getSnapshot(), gainDb });
    },
    [onChange]
  );
  const setSuppression = useCallback(
    (value: TNoiseMode) => {
      onChange('noiseSuppression', value as NoiseSuppression);
    },
    [onChange]
  );
  const setEchoCancellation = useCallback(
    (checked: boolean) => {
      onChange('echoCancellation', checked);
    },
    [onChange]
  );
  const setBrowserGain = useCallback(
    (checked: boolean) => {
      onChange('autoGainControl', checked);
    },
    [onChange]
  );
  const setNoiseGate = useCallback(
    (checked: boolean) => {
      onChange('noiseGateEnabled', checked);
    },
    [onChange]
  );
  const selectedSuppression =
    values.noiseSuppression === NoiseSuppression.DTLN
      ? NoiseSuppression.DEEPFILTERNET
      : values.noiseSuppression;
  const noiseGateWorkletAvailability = useSyncExternalStore(
    subscribeNoiseGateWorkletAvailability,
    getNoiseGateWorkletAvailabilitySnapshot,
    getNoiseGateWorkletAvailabilitySnapshot
  );
  const isNoiseGateAvailable = noiseGateWorkletAvailability.available;
  const micDspStatus = useSyncExternalStore(
    testMicDspStatus.subscribe,
    testMicDspStatus.getSnapshot,
    testMicDspStatus.getSnapshot
  );

  const {
    testAudioRef,
    permissionState,
    isTesting,
    getAudioLevelSnapshot,
    error: microphoneTestError,
    requestPermission,
    startTest,
    stopTest
  } = useMicrophoneTest({
    microphoneId: values.microphoneId,
    playbackId: values.playbackId,
    autoGainControl: !!values.autoGainControl,
    echoCancellation: !!values.echoCancellation,
    noiseSuppression: values.noiseSuppression,
    noiseGateEnabled: !!values.noiseGateEnabled,
    noiseGateThresholdDb:
      values.noiseGateThresholdDb ?? MICROPHONE_GATE_DEFAULT_THRESHOLD_DB,
    stereoInput: !!values.stereoInput
  });
  const {
    testVideoRef,
    isStarting: isVideoStarting,
    isTesting: isVideoTesting,
    isPreviewReady: isVideoPreviewReady,
    error: webcamTestError,
    startTest: startVideoTest,
    stopTest: stopVideoTest
  } = useWebcamTest({
    webcamId: values.webcamId,
    webcamResolution: values.webcamResolution,
    webcamFramerate: values.webcamFramerate
  });

  const didPrimeDevicesOnGrantedRef = useRef(false);
  const mutedByTestRef = useRef<{
    previousMicMuted: boolean;
    previousSoundMuted: boolean;
  } | null>(null);
  const restoreVoiceStateAfterTestRef = useRef<() => Promise<void>>(
    async () => {}
  );

  const restoreVoiceStateAfterTest = useCallback(async () => {
    if (!currentVoiceChannelId) {
      mutedByTestRef.current = null;
      return;
    }

    const mutedByTest = mutedByTestRef.current;
    if (!mutedByTest) return;

    mutedByTestRef.current = null;

    const voiceControlsBridge = getVoiceControlsBridge();
    if (!voiceControlsBridge) {
      toast.error(t('voiceControlsUnavailable'));
      return;
    }

    await voiceControlsBridge.setMicMuted(mutedByTest.previousMicMuted);
    await voiceControlsBridge.setSoundMuted(mutedByTest.previousSoundMuted);
  }, [currentVoiceChannelId, t]);

  useEffect(() => {
    restoreVoiceStateAfterTestRef.current = restoreVoiceStateAfterTest;
  }, [restoreVoiceStateAfterTest]);

  const startMicrophoneTest = useCallback(async () => {
    if (currentVoiceChannelId) {
      const voiceControlsBridge = getVoiceControlsBridge();
      if (!voiceControlsBridge) {
        toast.error(t('voiceControlsUnavailable'));
        return;
      }

      mutedByTestRef.current = {
        previousMicMuted: ownVoiceState.micMuted,
        previousSoundMuted: ownVoiceState.soundMuted
      };

      await voiceControlsBridge.setMicMuted(true);
      await voiceControlsBridge.setSoundMuted(true);
    } else {
      mutedByTestRef.current = null;
    }

    const didStart = await startTest();

    if (!didStart) {
      await restoreVoiceStateAfterTest();
      return;
    }
  }, [
    currentVoiceChannelId,
    ownVoiceState.micMuted,
    ownVoiceState.soundMuted,
    startTest,
    restoreVoiceStateAfterTest,
    t
  ]);

  const stopMicrophoneTest = useCallback(async () => {
    stopTest();
    await restoreVoiceStateAfterTest();
  }, [stopTest, restoreVoiceStateAfterTest]);

  const requestMicrophonePermission = useCallback(async () => {
    await requestPermission();
    await loadDevices();
  }, [requestPermission, loadDevices]);

  const startWebcamTest = useCallback(async () => {
    const didStart = await startVideoTest();
    if (!didStart) return;

    await loadDevices();
  }, [startVideoTest, loadDevices]);

  useEffect(() => {
    if (permissionState !== 'granted') {
      didPrimeDevicesOnGrantedRef.current = false;
      return;
    }

    if (didPrimeDevicesOnGrantedRef.current) return;
    didPrimeDevicesOnGrantedRef.current = true;

    const primeDevices = async () => {
      await requestPermission({ silent: true });
      await loadDevices();
    };

    primeDevices();
  }, [permissionState, requestPermission, loadDevices]);

  useEffect(() => {
    return () => {
      restoreVoiceStateAfterTestRef.current();
    };
  }, []);

  const handleStereoInputChange = useCallback(
    (checked: boolean) => onChange('stereoInput', checked),
    [onChange]
  );

  const handleMicrophoneBitrateChange = useCallback(
    (value: string) => onChange('microphoneBitrate', Number(value)),
    [onChange]
  );

  const hasMicrophones = inputDevices.length > 0;

  const isStereoCollapsed =
    !!values.stereoInput &&
    (!!values.echoCancellation ||
      !!values.autoGainControl ||
      values.noiseSuppression !== NoiseSuppression.NONE);

  const hasDefaultPlaybackOption = playbackDevices.some(
    (device) => device?.deviceId === DEFAULT_NAME
  );
  const hasDefaultVideoOption = videoDevices.some(
    (device) => device?.deviceId === DEFAULT_NAME
  );

  useEffect(() => {
    reset(devices);
  }, [devices, reset]);

  if (devicesLoading) {
    return <LoadingCard className="h-[600px]" />;
  }

  return (
    <SettingsSection title={t('devicesTitle')} description={t('devicesDesc')}>
      {desktopApi?.openMediaSettings && (
        <Alert variant="default">
          <Info />
          <AlertDescription>
            <div className="space-y-2">
              <p>
                {globalMedia
                  ? 'Media settings are managed in Desktop Settings.'
                  : 'Manage media settings in Desktop Settings.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={openDesktopMedia}
                >
                  Open Desktop Voice & Audio
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={exportLocalMedia}
                >
                  Export local media settings
                </Button>
              </div>
            </div>
          </AlertDescription>
        </Alert>
      )}
      {currentVoiceChannelId && (
        <Alert variant="default">
          <Info />
          <AlertDescription>{t('voiceChannelActiveInfo')}</AlertDescription>
        </Alert>
      )}
      <div className="space-y-6">
        <Group label={t('playbackLabel')}>
          <Select
            onValueChange={(value) => onChange('playbackId', value)}
            value={values.playbackId}
            disabled={playbackManaged || playbackDevices.length === 0}
          >
            <SelectTrigger className="w-full max-w-92">
              <SelectValue placeholder={t('playbackPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {!hasDefaultPlaybackOption && (
                  <SelectItem value={DEFAULT_NAME}>
                    {t('defaultOutput')}
                  </SelectItem>
                )}
                {playbackDevices.map((device) => (
                  <SelectItem
                    key={device?.deviceId}
                    value={device?.deviceId || DEFAULT_NAME}
                  >
                    {device?.label.trim() || t('defaultOutput')}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Group>

        {hotkeysEnabled && (
          <HotkeyBindGroup
            actionId={CoreHotkeyAction.TOGGLE_SOUND}
            label={t('hotkeyToggleSound')}
          />
        )}

        <Group label={t('microphoneLabel')}>
          <Select
            onValueChange={(value) => onChange('microphoneId', value)}
            value={values.microphoneId}
            disabled={microphoneManaged || inputDevices.length === 0}
          >
            <SelectTrigger className="w-full max-w-92">
              <SelectValue placeholder={t('microphonePlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {inputDevices.map((device) => (
                  <SelectItem
                    key={device?.deviceId}
                    value={device?.deviceId || DEFAULT_NAME}
                  >
                    {device?.label.trim() || t('defaultMicrophone')}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          {!globalMedia && (
            <>
              <VoiceCaptureSettings
                settings={{ ...values, noiseSuppression: selectedSuppression }}
                labels={{
                  suppression: t('noiseSuppressionLabel'),
                  off: t('noiseSuppressionNone'),
                  echoCancellation: t('echoCancellationLabel'),
                  browserGain: t('browserGainLabel'),
                  gate: t('noiseGateLabel')
                }}
                gateUnavailable={!isNoiseGateAvailable}
                suppressionHelp={
                  <Tooltip content={<SupressionHelp />}>
                    <button
                      type="button"
                      aria-label={t('noiseSuppressionInfoTitle')}
                    >
                      <Info className="size-4 text-muted-foreground" />
                    </button>
                  </Tooltip>
                }
                onSuppressionChange={setSuppression}
                onEchoChange={setEchoCancellation}
                onBrowserGainChange={setBrowserGain}
                onGateChange={setNoiseGate}
              />
              {!isNoiseGateAvailable && (
                <p className="text-xs text-muted-foreground">
                  {t('noiseGateUnavailable')}
                </p>
              )}
            </>
          )}

          <Group label={t('stereoInputLabel')}>
            <Switch
              checked={!!values.stereoInput}
              onCheckedChange={handleStereoInputChange}
            />
          </Group>
          {values.stereoInput && (
            <p className="text-xs text-muted-foreground">
              {t('stereoInputSingleMicHint')}
            </p>
          )}

          {isStereoCollapsed && (
            <p className="text-xs text-muted-foreground">
              {t('stereoInputCollapsedHint')}
            </p>
          )}

          <Group
            label={t('microphoneBitrateLabel')}
            description={t('microphoneBitrateDesc')}
          >
            <Select
              value={String(values.microphoneBitrate)}
              onValueChange={handleMicrophoneBitrateChange}
            >
              <SelectTrigger className="w-full max-w-92">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {AUDIO_BITRATES_KBPS.map((bitrate) => (
                    <SelectItem key={bitrate} value={String(bitrate)}>
                      {bitrate} kbps
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Group>
        </Group>

        {hotkeysEnabled && <MicModeGroup />}

        <Group label={t('microphoneTestLabel')}>
          <div className="flex flex-wrap items-center gap-2">
            {permissionState !== 'granted' && (
              <Button variant="outline" onClick={requestMicrophonePermission}>
                {t('permitMicAccess')}
              </Button>
            )}

            {!isTesting ? (
              <Button
                variant="secondary"
                onClick={() => void startMicrophoneTest()}
                disabled={permissionState === 'denied' || !hasMicrophones}
              >
                {t('startTestBtn')}
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => void stopMicrophoneTest()}
              >
                {t('stopTestBtn')}
              </Button>
            )}
          </div>

          {currentVoiceChannelId && isTesting && (
            <p className="text-sm text-muted-foreground">
              {t('mutedDuringTest')}
            </p>
          )}

          <MicrophoneTestLevelBar
            isTesting={isTesting}
            noiseGateEnabled={values.noiseGateEnabled}
            noiseGateControlsDisabled={!!globalMedia || !isNoiseGateAvailable}
            noiseGateThresholdDb={values.noiseGateThresholdDb}
            onThresholdChange={(value) =>
              onChange('noiseGateThresholdDb', value)
            }
            getAudioLevelSnapshot={getAudioLevelSnapshot}
          />

          {microphoneTestError && (
            <Alert variant="destructive">
              <Info />
              <AlertDescription>{microphoneTestError}</AlertDescription>
            </Alert>
          )}
          <MicrophoneDiagnostics status={micDspStatus} />

          <MicrophoneMonitorSwitch isTesting={isTesting} />
          {!globalMedia && (
            <MicrophoneCalibration
              microphoneId={values.microphoneId ?? DEFAULT_NAME}
              disabled={isTesting || !!currentVoiceChannelId}
              current={{
                gainDb: voiceEffects.gainDb,
                noiseGateThresholdDb:
                  values.noiseGateThresholdDb ??
                  MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
              }}
              onApply={applyCalibration}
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
          )}
          <audio ref={testAudioRef} className="hidden" />
        </Group>
        {!globalMedia && <VoiceEffectsSettings />}
      </div>

      <Separator />

      <div className="space-y-6">
        <Group label={t('webcamLabel')}>
          <div className="space-y-4">
            <Select
              onValueChange={(value) => onChange('webcamId', value)}
              value={values.webcamId}
              disabled={webcamManaged}
            >
              <SelectTrigger className="w-full max-w-96">
                <SelectValue placeholder={t('webcamPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {!hasDefaultVideoOption && (
                    <SelectItem value={DEFAULT_NAME}>
                      {t('defaultWebcam')}
                    </SelectItem>
                  )}
                  {videoDevices.map((device) => (
                    <SelectItem
                      key={device?.deviceId}
                      value={device?.deviceId || DEFAULT_NAME}
                    >
                      {device?.label.trim() || t('defaultWebcam')}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <div className="group relative aspect-video w-full max-w-[28rem] overflow-hidden rounded-md border border-border bg-muted/40">
              <video
                ref={testVideoRef}
                autoPlay
                muted
                playsInline
                className={`h-full w-full object-cover transition-opacity duration-150 ${
                  values.mirrorOwnVideo ? '-scale-x-100' : ''
                } ${isVideoTesting ? 'opacity-100' : 'opacity-0'}`}
              />

              {!isVideoTesting && !isVideoStarting && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <Button
                    variant="secondary"
                    onClick={() => void startWebcamTest()}
                  >
                    {t('startVideoPreviewBtn')}
                  </Button>
                </div>
              )}

              {(isVideoStarting ||
                (isVideoTesting && !isVideoPreviewReady)) && (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">
                  {t('startingCamera')}
                </div>
              )}

              {isVideoTesting && (
                <div className="pointer-events-none absolute inset-0 flex items-start justify-end p-3 opacity-100 transition-opacity duration-150 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                  <Button
                    variant="secondary"
                    className="pointer-events-auto"
                    onClick={stopVideoTest}
                  >
                    {t('stopVideoPreviewBtn')}
                  </Button>
                </div>
              )}
            </div>

            {webcamTestError && (
              <Alert variant="destructive">
                <Info />
                <AlertDescription>{webcamTestError}</AlertDescription>
              </Alert>
            )}

            {!globalMedia ? (
              <>
                <ResolutionFpsControl
                  framerate={values.webcamFramerate}
                  resolution={values.webcamResolution}
                  onFramerateChange={(value) =>
                    onChange('webcamFramerate', value)
                  }
                  onResolutionChange={(value) =>
                    onChange('webcamResolution', value as Resolution)
                  }
                />

                <Group label={t('mirrorOwnVideoLabel')}>
                  <Switch
                    checked={!!values.mirrorOwnVideo}
                    onCheckedChange={(checked) =>
                      onChange('mirrorOwnVideo', checked)
                    }
                  />
                </Group>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Desktop camera: {values.webcamResolution} ·{' '}
                {values.webcamFramerate} FPS
              </p>
            )}
          </div>
        </Group>
      </div>
    </SettingsSection>
  );
});

export { Devices };
