import { ScreenShareSettings } from '@/components/screen-share-settings';
import { usePublicServerSettings } from '@/features/server/hooks';
import { getDesktopApi } from '@/helpers/desktop-api';
import { VideoCodec, type TDeviceSettings } from '@/types';
import {
  clampStreamBitrate,
  isNativeScreenCodec,
  nativeCaptureSettings,
  streamBitrateBounds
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
  rememberEngine?: boolean;
  defaultEngine?: TScreenShareChoice['engine'];
  onConfirm: (choice: TScreenShareChoice) => void;
  onCancel: () => void;
};

const ScreenShareOptionsDialog = memo(
  ({
    isOpen,
    settings,
    nativeAvailable = false,
    rememberEngine = true,
    defaultEngine,
    onConfirm,
    onCancel
  }: TScreenShareOptionsDialogProps) => {
    const { t } = useTranslation(['dialogs', 'settings']);
    const isWindows = navigator.platform.startsWith('Win');
    const desktop = getDesktopApi();
    const windowsObsSystemAudio =
      isWindows && desktop?.windowsObsSystemAudio === true;
    const [values, setValues] = useState(settings);
    const [preferences] = useState(loadScreenSharePreferences);
    const [engine, setEngine] = useState<'obs' | 'chromium'>(() =>
      selectScreenShareEngine(
        { ...preferences, engine: defaultEngine ?? preferences.engine },
        nativeAvailable
      )
    );
    // Native audio selection remains explicit for each session.
    const [audio, setAudio] = useState('off');
    const [audioApplications, setAudioApplications] = useState<string[]>([]);
    const [loadingAudio, setLoadingAudio] = useState(false);
    const server = usePublicServerSettings();
    const serverCap = server?.webRtcMaxBitrate;
    const bounds = streamBitrateBounds(serverCap, engine === 'obs');
    const nativeCodec = isNativeScreenCodec(values.screenCodec)
      ? values.screenCodec
      : VideoCodec.AUTO;
    const nativeSettings = nativeCaptureSettings({
      ...values,
      screenCodec: nativeCodec,
      screenBitrate: clampStreamBitrate(values.screenBitrate, serverCap, true)
    });
    const canConfirm =
      bounds.supported &&
      (engine !== 'obs' ||
        (nativeAvailable && nativeSettings !== null && !loadingAudio));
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

    const handleWindowsObsAudioChange = useCallback((checked: boolean) => {
      setAudio(checked ? 'system' : 'off');
    }, []);

    const handleConfirm = () => {
      if (!canConfirm) return;
      // Keep user defaults, including values above a particular server's cap.
      // The selected bitrate is clamped only in the actual capture path.
      const choice: TScreenShareChoice =
        engine === 'obs' && nativeSettings
          ? { engine, settings: values, ...nativeSettings, audio }
          : { engine: 'chromium', settings: values };
      if (rememberEngine) saveScreenSharePreferences(choice, nativeAvailable);
      onConfirm(choice);
    };

    return (
      <AlertDialog open={isOpen}>
        <AlertDialogContent className="max-h-[85dvh] gap-3 overflow-y-auto p-4 sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('screenShareTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('screenShareMessage')}
            </AlertDialogDescription>
          </AlertDialogHeader>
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
          {engine === 'obs' && !canConfirm && !loadingAudio && (
            <p role="alert" className="text-sm text-destructive">
              {!bounds.supported
                ? 'Server bitrate limit is too low for OBS.'
                : t('nativeScreenShareInvalidQuality')}
            </p>
          )}
          {engine === 'obs' && isWindows && !windowsObsSystemAudio && (
            <p className="text-sm text-muted-foreground">
              {t('windowsObsVideoOnly')}
            </p>
          )}
          {engine === 'obs' && windowsObsSystemAudio && (
            <>
              <div className="flex items-center gap-2">
                <Switch
                  id="obs-windows-audio"
                  checked={audio === 'system'}
                  onCheckedChange={handleWindowsObsAudioChange}
                />
                <Label htmlFor="obs-windows-audio">
                  {t('shareSystemAudio')}
                </Label>
              </div>
              {audio === 'system' && (
                <p className="text-sm text-muted-foreground">
                  {t('windowsObsSystemAudioNote')}
                </p>
              )}
            </>
          )}
          {engine === 'obs' && !isWindows && (
            <div className="space-y-3">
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
            </div>
          )}
          {engine === 'chromium' && (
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
            </>
          )}
          {engine === 'obs' && (
            <details className="rounded-md border">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                {t('settings:screenSharingLabel')}
              </summary>
              <div className="space-y-3 border-t px-3 py-3">
                <ScreenShareSettings
                  values={{ ...values, screenCodec: nativeCodec }}
                  onChange={handleChange}
                  native
                  sessionOnly
                />
              </div>
            </details>
          )}
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel onClick={onCancel}>
              {t('cancel')}
            </AlertDialogCancel>
            <AutoFocus>
              <AlertDialogAction onClick={handleConfirm} disabled={!canConfirm}>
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
