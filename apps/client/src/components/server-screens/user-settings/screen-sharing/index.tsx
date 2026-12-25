import { StreamBenchmarkPopover } from '@/components/channel-view/voice/stream-benchmark-popover';
import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import { Protect } from '@/components/protect';
import { ScreenShareSettings } from '@/components/screen-share-settings';
import { useSettingsForm } from '@/components/server-screens/settings-shell/use-settings-form';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { useChannelCan } from '@/features/server/hooks';
import { isDesktopApp } from '@/helpers/is-desktop-app';
import type { TDeviceSettings } from '@/types';
import { ChannelPermission, Permission } from '@sharkord/shared';
import {
  Alert,
  AlertDescription,
  LoadingCard,
  SettingsSection
} from '@sharkord/ui';
import { Info } from 'lucide-react';
import { memo, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { NativeSharePopover } from '../devices/native-share-popover';

const ScreenSharing = memo(() => {
  const { t } = useTranslation('settings');
  const currentVoiceChannelId = useCurrentVoiceChannelId();
  const channelCan = useChannelCan(currentVoiceChannelId);
  const { devices, globalMedia, saveDevices, loading } = useDevices();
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

  useEffect(() => {
    reset(devices);
  }, [devices, reset]);

  if (loading) {
    return <LoadingCard className="h-[600px]" />;
  }

  return (
    <SettingsSection
      title={t('screenSharingTitle')}
      description={t('screenSharingDesc')}
    >
      {!isDesktopApp() && (
        <Alert variant="default">
          <Info />
          <AlertDescription>
            {t('screenSharingDesktopAppHint')}
          </AlertDescription>
        </Alert>
      )}

      <ScreenShareSettings
        values={values}
        onChange={onChange}
        readOnly={!!globalMedia}
      />

      {currentVoiceChannelId && (
        <div className="flex flex-wrap gap-2">
          <Protect permission={Permission.SHARE_SCREEN}>
            <NativeSharePopover
              key={currentVoiceChannelId}
              disabled={!channelCan(ChannelPermission.SHARE_SCREEN)}
            />
          </Protect>
          {import.meta.env.VITE_VIBEKORD_BENCHMARK === '1' && (
            <StreamBenchmarkPopover
              key={currentVoiceChannelId}
              channelId={currentVoiceChannelId}
            />
          )}
        </div>
      )}

      <span className="text-sm text-muted-foreground">
        {t('screenSharingNote')}
      </span>
    </SettingsSection>
  );
});

export { ScreenSharing };
