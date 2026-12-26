import { LanguageSwitcher } from '@/components/language-switcher';
import { ThemeProviderContext } from '@/components/theme-provider/context';
import { Group, SettingsSection, ThemePicker } from '@sharkord/ui';
import { memo, useContext } from 'react';
import { useTranslation } from 'react-i18next';

const Appearance = memo(() => {
  const { t } = useTranslation('settings');
  const { preset, setPreset } = useContext(ThemeProviderContext);

  return (
    <SettingsSection title={t('appearanceTab')}>
      <Group label={t('themeLabel')}>
        <ThemePicker
          label={t('themeLabel')}
          value={preset}
          onChange={setPreset}
        />
      </Group>
      <Group label={t('languageLabel')} description={t('languageDesc')}>
        <LanguageSwitcher />
      </Group>
    </SettingsSection>
  );
});

export { Appearance };
