import { useSettingsForm } from '@/components/server-screens/settings-shell/use-settings-form';
import { useAdminSharedServices } from '@/features/server/admin/hooks';
import { getTRPCClient } from '@/lib/trpc';
import {
  SHARED_SERVICES_MAX_MBIT,
  SHARED_SERVICES_MIN_MBIT,
  type TSharedServicesSettings
} from '@sharkord/shared';
import { Group, LoadingCard, SettingsSection, Switch } from '@sharkord/ui';
import { memo, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { NumberInput } from '../number-input';

const INITIAL_VALUES: TSharedServicesSettings = {
  enabled: false,
  maxMbitPerUser: SHARED_SERVICES_MIN_MBIT
};

const SharedServices = memo(() => {
  const { t } = useTranslation('settings');
  const { settings, loading } = useAdminSharedServices();

  const onSave = useCallback(async (values: TSharedServicesSettings) => {
    const trpc = getTRPCClient();

    await trpc.sharedServices.updateSettings.mutate({
      enabled: values.enabled,
      maxMbitPerUser: Math.round(values.maxMbitPerUser)
    });
  }, []);

  const { values, onChange, reset } = useSettingsForm<TSharedServicesSettings>({
    initialValues: INITIAL_VALUES,
    onSave,
    successMessage: t('settingsUpdated'),
    errorMessage: t('failedUpdateSettings')
  });

  useEffect(() => {
    if (settings) reset(settings);
  }, [settings, reset]);

  const handleEnabledChange = useCallback(
    (enabled: boolean) => onChange('enabled', enabled),
    [onChange]
  );

  const handleMaxMbitChange = useCallback(
    (maxMbitPerUser: number) => onChange('maxMbitPerUser', maxMbitPerUser),
    [onChange]
  );

  if (loading) {
    return <LoadingCard className="h-[300px]" />;
  }

  return (
    <SettingsSection
      title={t('sharedServicesTitle')}
      description={t('sharedServicesDesc')}
    >
      <Group
        label={t('sharedServicesEnabledLabel')}
        description={t('sharedServicesEnabledDesc')}
      >
        <Switch
          aria-label={t('sharedServicesEnabledLabel')}
          checked={values.enabled}
          onCheckedChange={handleEnabledChange}
        />
      </Group>
      <Group
        label={t('sharedServicesMbitLabel')}
        description={t('sharedServicesMbitDesc')}
      >
        <NumberInput
          aria-label={t('sharedServicesMbitLabel')}
          min={SHARED_SERVICES_MIN_MBIT}
          max={SHARED_SERVICES_MAX_MBIT}
          value={values.maxMbitPerUser}
          onChange={handleMaxMbitChange}
        />
      </Group>
    </SettingsSection>
  );
});

export { SharedServices };
