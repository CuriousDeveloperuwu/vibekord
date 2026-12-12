import { ScreenShareSettings } from '@/components/screen-share-settings';
import { getDesktopApi } from '@/helpers/desktop-api';
import type { TDeviceSettings } from '@/types';
import {
  isNativeCaptureBitrate,
  isNativeCaptureCodec,
  isNativeCaptureProfile,
  NATIVE_CAPTURE_MAX_BITRATE,
  NATIVE_CAPTURE_MIN_BITRATE,
  NATIVE_CAPTURE_PROFILES,
  type TNativeCaptureCodec,
  type TNativeCaptureProfile
} from '@sharkord/shared';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AutoFocus,
  Button,
  DetailsSection,
  Label,
  Switch
} from '@sharkord/ui';
import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { TDialogBaseProps } from '../types';
import { AllAudioNote } from './all-audio-note';
import {
  loadScreenSharePreferences,
  saveScreenSharePreferences,
  selectScreenShareEngine
} from './preferences';
import type { TScreenShareChoice } from './types';

type TScreenShareOptionsDialogProps = TDialogBaseProps & {
  settings: TDeviceSettings;
  nativeAvailable?: boolean;
  onConfirm: (choice: TScreenShareChoice) => void;
  onCancel: () => void;
};

const ScreenShareOptionsDialog = memo(
  ({
    isOpen,
    settings,
    nativeAvailable = false,
    onConfirm,
    onCancel
  }: TScreenShareOptionsDialogProps) => {
    const { t } = useTranslation('dialogs');
    const [values, setValues] = useState(settings);
    const [preferences] = useState(loadScreenSharePreferences);
    const [engine, setEngine] = useState<'obs' | 'chromium'>(() =>
      selectScreenShareEngine(preferences, nativeAvailable)
    );
    const [profile, setProfile] = useState<TNativeCaptureProfile>(
      preferences.profile ?? '720p60'
    );
    const [codec, setCodec] = useState<TNativeCaptureCodec>(
      preferences.codec ?? 'h264'
    );
    const [bitrateInput, setBitrateInput] = useState<string | undefined>(
      preferences.bitrate === undefined
        ? undefined
        : String(preferences.bitrate)
    );
    const [audio, setAudio] = useState('off');
    const [audioApplications, setAudioApplications] = useState<string[]>([]);
    const [loadingAudio, setLoadingAudio] = useState(false);
    const preset =
      NATIVE_CAPTURE_PROFILES.find(({ id }) => id === profile) ??
      NATIVE_CAPTURE_PROFILES[0];
    const bitrate = Number(bitrateInput ?? preset.bitrate);
    const validBitrate = isNativeCaptureBitrate(bitrate);
    const refreshAudioApplications = async () => {
      const desktop = getDesktopApi();
      if (!desktop?.listNativeAudioApplications) return;
      setLoadingAudio(true);
      try {
        const apps = await desktop.listNativeAudioApplications();
        setAudioApplications(apps);
        if (audio.startsWith('app:') && !apps.includes(audio.slice(4)))
          setAudio('off');
      } catch {
        toast.error('Could not list PipeWire audio applications');
      } finally {
        setLoadingAudio(false);
      }
    };

    const handleChange = useCallback(
      <K extends keyof TDeviceSettings>(key: K, value: TDeviceSettings[K]) => {
        setValues((previous) => ({ ...previous, [key]: value }));
      },
      []
    );

    const handleShareSystemAudioChange = useCallback(
      (checked: boolean) => handleChange('shareSystemAudio', checked),
      [handleChange]
    );

    const handleConfirm = useCallback(() => {
      if (engine === 'obs') {
        if (!nativeAvailable || !validBitrate) return;
        const choice: TScreenShareChoice = {
          engine,
          profile,
          codec,
          bitrate,
          audio
        };
        saveScreenSharePreferences(choice, nativeAvailable);
        onConfirm(choice);
      } else {
        const choice: TScreenShareChoice = { engine, settings: values };
        saveScreenSharePreferences(choice, nativeAvailable);
        onConfirm(choice);
      }
    }, [
      onConfirm,
      values,
      engine,
      nativeAvailable,
      validBitrate,
      profile,
      codec,
      bitrate,
      audio
    ]);

    return (
      <AlertDialog open={isOpen}>
        <AlertDialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('screenShareTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('screenShareMessage')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {!nativeAvailable && preferences.engine === 'obs' && (
            <p className="text-xs text-muted-foreground">
              Native OBS is unavailable for this share. Chromium will be used;
              your OBS settings are retained.
            </p>
          )}
          {nativeAvailable && (
            <div className="space-y-2">
              <Label htmlFor="screen-share-engine">Capture engine</Label>
              <select
                id="screen-share-engine"
                className="w-full rounded border bg-background p-2 text-sm"
                value={engine}
                onChange={(event) =>
                  setEngine(
                    event.currentTarget.value === 'obs' ? 'obs' : 'chromium'
                  )
                }
              >
                <option value="obs">OBS (native)</option>
                <option value="chromium">Chromium (WebRTC)</option>
              </select>
            </div>
          )}
          {engine === 'obs' ? (
            <div className="space-y-3">
              <Label htmlFor="native-profile">Quality preset</Label>
              <select
                id="native-profile"
                className="w-full rounded border bg-background p-2 text-sm"
                value={profile}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  if (isNativeCaptureProfile(value)) {
                    setProfile(value);
                    setBitrateInput(undefined);
                  }
                }}
              >
                {NATIVE_CAPTURE_PROFILES.map(({ id, width, height, fps }) => (
                  <option key={id} value={id}>
                    {width}×{height} · {fps} FPS
                  </option>
                ))}
              </select>
              <Label htmlFor="native-bitrate">Bitrate (kbit/s)</Label>
              <input
                id="native-bitrate"
                type="number"
                step={1}
                min={NATIVE_CAPTURE_MIN_BITRATE}
                max={NATIVE_CAPTURE_MAX_BITRATE}
                className="w-full rounded border bg-background p-2 text-sm"
                value={bitrateInput ?? preset.bitrate}
                onChange={(event) => setBitrateInput(event.currentTarget.value)}
                aria-invalid={!validBitrate}
              />
              <p className="text-xs text-muted-foreground">
                {validBitrate
                  ? `${bitrate / 1000} Mbps · preset default ${preset.bitrate / 1000} Mbps`
                  : 'Enter an integer from 500 to 100000 kbit/s.'}
              </p>
              <Label htmlFor="native-codec">Encoder</Label>
              <select
                id="native-codec"
                className="w-full rounded border bg-background p-2 text-sm"
                value={codec}
                onChange={(event) => {
                  if (isNativeCaptureCodec(event.currentTarget.value))
                    setCodec(event.currentTarget.value);
                }}
              >
                <option value="h264">H.264 (Hardware)</option>
                <option value="av1">AV1 (Hardware)</option>
              </select>
              <Label htmlFor="native-audio">Audio</Label>
              <div className="flex gap-2">
                <select
                  id="native-audio"
                  className="min-w-0 flex-1 rounded border bg-background p-2 text-sm"
                  value={audio}
                  disabled={loadingAudio}
                  onChange={(event) => setAudio(event.currentTarget.value)}
                >
                  <option value="off">No audio</option>
                  <option value="system">
                    System audio (exclude Vibekord)
                  </option>
                  {audioApplications.map((binary) => (
                    <option key={binary} value={`app:${binary}`}>
                      {binary}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={loadingAudio}
                  onClick={() => void refreshAudioApplications()}
                >
                  {loadingAudio ? 'Loading…' : 'Find apps'}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Start playback before finding an application. A system dialog
                will ask you to select a screen or window.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Switch
                  id="share-system-audio"
                  checked={values.shareSystemAudio}
                  onCheckedChange={handleShareSystemAudioChange}
                />
                <Label htmlFor="share-system-audio">
                  {t('shareSystemAudio')}
                </Label>
              </div>
              {values.shareSystemAudio && <AllAudioNote />}
              <DetailsSection title={t('additionalScreenShareSettings')}>
                <ScreenShareSettings values={values} onChange={handleChange} />
              </DetailsSection>
            </>
          )}
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel onClick={onCancel}>
              {t('cancel')}
            </AlertDialogCancel>
            <AutoFocus>
              <AlertDialogAction
                onClick={handleConfirm}
                disabled={engine === 'obs' && (!validBitrate || loadingAudio)}
              >
                {t('screenShareConfirm')}
              </AlertDialogAction>
            </AutoFocus>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }
);

export { ScreenShareOptionsDialog };
