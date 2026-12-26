import { AUDIO_BITRATES_KBPS, DEGRADATION_PREFERENCES } from '@sharkord/shared';
import { SettingsSection } from '@sharkord/ui';
import { memo, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TDesktopSettings } from '../../shared/types';
import { PreferenceSelect } from './preference-select';
import { useMediaExtras } from './use-client-preferences';

const DEFAULT_STREAM_BITRATE_KBPS = 128;
const BITRATE_OPTIONS = AUDIO_BITRATES_KBPS.map((bitrate) => ({
  value: String(bitrate),
  label: `${bitrate} kbps`
}));

type TStreamingExtrasProps = {
  settings: TDesktopSettings;
};

const StreamingExtras = memo(({ settings }: TStreamingExtrasProps) => {
  const { t } = useTranslation();
  const { extras, update } = useMediaExtras(settings);
  const degradations = useMemo(
    () =>
      DEGRADATION_PREFERENCES.map((value) => ({
        value,
        label: t(`settings.underLoad.${value}`)
      })),
    [t]
  );

  const handleBitrateChange = useCallback(
    (value: string) => update({ screenAudioBitrate: Number(value) }),
    [update]
  );
  const handleDegradationChange = useCallback(
    (value: string) => {
      const screenDegradationPreference = DEGRADATION_PREFERENCES.find(
        (preference) => preference === value
      );

      update({ screenDegradationPreference });
    },
    [update]
  );

  return (
    <SettingsSection title={t('settings.streamQuality')}>
      <PreferenceSelect
        label={t('settings.streamAudioBitrate')}
        value={String(extras.screenAudioBitrate ?? DEFAULT_STREAM_BITRATE_KBPS)}
        options={BITRATE_OPTIONS}
        onChange={handleBitrateChange}
      />
      <PreferenceSelect
        label={t('settings.underLoad.label')}
        value={extras.screenDegradationPreference ?? 'auto'}
        options={degradations}
        onChange={handleDegradationChange}
      />
    </SettingsSection>
  );
});

export { StreamingExtras };
