import { AUDIO_BITRATES_KBPS, MIC_MODE_PREFERENCE } from '@sharkord/shared';
import { Group, SettingsSection, Switch } from '@sharkord/ui';
import { memo, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TDesktopSettings } from '../../shared/types';
import { PreferenceSelect } from './preference-select';
import { savePreference, useMediaExtras } from './use-client-preferences';

const DEFAULT_MICROPHONE_BITRATE_KBPS = 64;
const BITRATE_OPTIONS = AUDIO_BITRATES_KBPS.map((bitrate) => ({
  value: String(bitrate),
  label: `${bitrate} kbps`
}));

type TVoiceExtrasProps = {
  settings: TDesktopSettings;
};

const VoiceExtras = memo(({ settings }: TVoiceExtrasProps) => {
  const { t } = useTranslation();
  const { extras, update } = useMediaExtras(settings);
  const micModes = useMemo(
    () => [
      { value: 'open', label: t('settings.micModeOpen') },
      { value: 'push-to-talk', label: t('settings.micModePushToTalk') }
    ],
    [t]
  );

  const handleMicModeChange = useCallback(
    (value: string) => savePreference(MIC_MODE_PREFERENCE, value),
    []
  );
  const handleStereoChange = useCallback(
    (stereoInput: boolean) => update({ stereoInput }),
    [update]
  );
  const handleBitrateChange = useCallback(
    (value: string) => update({ microphoneBitrate: Number(value) }),
    [update]
  );

  return (
    <SettingsSection title={t('settings.microphone')}>
      <PreferenceSelect
        label={t('settings.micMode')}
        value={settings.clientPreferences?.[MIC_MODE_PREFERENCE] ?? 'open'}
        options={micModes}
        onChange={handleMicModeChange}
      />
      <Group label={t('settings.stereoInput')}>
        <Switch
          aria-label={t('settings.stereoInput')}
          checked={!!extras.stereoInput}
          onCheckedChange={handleStereoChange}
        />
      </Group>
      <PreferenceSelect
        label={t('settings.microphoneBitrate')}
        value={String(
          extras.microphoneBitrate ?? DEFAULT_MICROPHONE_BITRATE_KBPS
        )}
        options={BITRATE_OPTIONS}
        onChange={handleBitrateChange}
      />
    </SettingsSection>
  );
});

export { VoiceExtras };
