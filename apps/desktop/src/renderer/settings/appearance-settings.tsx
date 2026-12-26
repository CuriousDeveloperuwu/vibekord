import {
  getThemePreset,
  LANGUAGE_PREFERENCE,
  THEME_PREFERENCE,
  type TThemePresetId
} from '@sharkord/shared';
import { Group, SettingsSection, ThemePicker } from '@sharkord/ui';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { TDesktopSettings } from '../../shared/types';
import { PreferenceSelect } from './preference-select';
import { savePreference } from './use-client-preferences';

const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'cs', label: 'Čeština' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
  { value: 'it', label: 'Italiano' },
  { value: 'ru', label: 'Русский' },
  { value: 'zh', label: '中文' },
  { value: 'pt-BR', label: 'Português (Brasil)' },
  { value: 'tr', label: 'Türkçe' }
];

type TAppearanceSettingsProps = {
  settings: TDesktopSettings;
};

const AppearanceSettings = memo(({ settings }: TAppearanceSettingsProps) => {
  const { t, i18n } = useTranslation();
  const preset = getThemePreset(settings.clientPreferences?.[THEME_PREFERENCE]);

  const handleThemeChange = useCallback(
    (id: TThemePresetId) => savePreference(THEME_PREFERENCE, id),
    []
  );
  const handleLanguageChange = useCallback(
    (language: string) => savePreference(LANGUAGE_PREFERENCE, language),
    []
  );

  return (
    <SettingsSection title={t('settings.appearance')}>
      <Group label={t('settings.theme')}>
        <ThemePicker
          label={t('settings.theme')}
          value={preset.id}
          onChange={handleThemeChange}
        />
      </Group>
      <PreferenceSelect
        label={t('settings.language')}
        value={i18n.language}
        options={LANGUAGES}
        onChange={handleLanguageChange}
      />
    </SettingsSection>
  );
});

export { AppearanceSettings };
