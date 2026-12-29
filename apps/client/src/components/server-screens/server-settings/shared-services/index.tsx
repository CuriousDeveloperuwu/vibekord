import { useSettingsForm } from '@/components/server-screens/settings-shell/use-settings-form';
import { useAdminSharedServices } from '@/features/server/admin/hooks';
import { getTRPCClient } from '@/lib/trpc';
import {
  SHARED_SERVICES_MAX_MBIT,
  SHARED_SERVICES_MIN_MBIT,
  type TSharedServicesSettings
} from '@sharkord/shared';
import {
  Group,
  Input,
  LoadingCard,
  SettingsSection,
  Switch
} from '@sharkord/ui';
import { memo, useCallback, useEffect, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { NumberInput } from '../number-input';
import { SteamGridDbKey } from './steam-grid-db-key';

const INITIAL_VALUES: TSharedServicesSettings = {
  enabled: false,
  maxMbitPerUser: SHARED_SERVICES_MIN_MBIT,
  allowDirect: false,
  stunServer: ''
};

const SharedServices = memo(() => {
  const { t } = useTranslation('settings');
  const { settings, stunPort, hasSteamGridDbKey, loading } =
    useAdminSharedServices();

  const onSave = useCallback(async (values: TSharedServicesSettings) => {
    const trpc = getTRPCClient();

    await trpc.sharedServices.updateSettings.mutate({
      ...values,
      maxMbitPerUser: Math.round(values.maxMbitPerUser)
    });
  }, []);

  const { values, errors, onChange, reset } =
    useSettingsForm<TSharedServicesSettings>({
      initialValues: INITIAL_VALUES,
      onSave,
      successMessage: t('settingsUpdated'),
      errorMessage: t('failedUpdateSettings')
    });

  useEffect(() => {
    // older servers do not have all of them
    if (settings) reset({ ...INITIAL_VALUES, ...settings });
  }, [settings, reset]);

  const handleEnabledChange = useCallback(
    (enabled: boolean) => onChange('enabled', enabled),
    [onChange]
  );

  const handleMaxMbitChange = useCallback(
    (maxMbitPerUser: number) => onChange('maxMbitPerUser', maxMbitPerUser),
    [onChange]
  );

  const handleAllowDirectChange = useCallback(
    (allowDirect: boolean) => onChange('allowDirect', allowDirect),
    [onChange]
  );

  const handleStunServerChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) =>
      onChange('stunServer', event.target.value),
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
      <Group
        label={t('sharedServicesDirectLabel')}
        description={t('sharedServicesDirectDesc')}
      >
        <Switch
          aria-label={t('sharedServicesDirectLabel')}
          checked={values.allowDirect}
          onCheckedChange={handleAllowDirectChange}
        />
      </Group>
      {values.allowDirect && (
        <Group
          label={t('sharedServicesStunLabel')}
          description={t('sharedServicesStunDesc', { port: stunPort })}
        >
          <Input
            className="max-w-sm"
            aria-label={t('sharedServicesStunLabel')}
            placeholder="stun.example.com:3478"
            value={values.stunServer}
            error={errors.stunServer}
            onChange={handleStunServerChange}
          />
        </Group>
      )}
      {hasSteamGridDbKey !== undefined && (
        <SteamGridDbKey hasStoredKey={hasSteamGridDbKey} />
      )}
    </SettingsSection>
  );
});

export { SharedServices };
