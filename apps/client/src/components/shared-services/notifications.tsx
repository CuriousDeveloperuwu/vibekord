import {
  setNotifyPrivateServices,
  setNotifyPublicServices
} from '@/features/app/actions';
import {
  useNotifyPrivateServices,
  useNotifyPublicServices
} from '@/features/app/hooks';
import { Group, Switch } from '@sharkord/ui';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Section } from './section';

const Notifications = memo(() => {
  const { t } = useTranslation('sidebar');
  const isPublicOn = useNotifyPublicServices();
  const isPrivateOn = useNotifyPrivateServices();

  return (
    <Section title={t('serviceNotifications')}>
      <div className="space-y-4 rounded-lg border border-border bg-card p-4">
        <Group
          label={t('publicServices')}
          description={t('publicServicesNotificationDescription')}
        >
          <Switch
            aria-label={t('publicServices')}
            checked={isPublicOn}
            onCheckedChange={setNotifyPublicServices}
          />
        </Group>
        <Group
          label={t('privateServices')}
          description={t('privateServicesNotificationDescription')}
        >
          <Switch
            aria-label={t('privateServices')}
            checked={isPrivateOn}
            onCheckedChange={setNotifyPrivateServices}
          />
        </Group>
      </div>
    </Section>
  );
});

export { Notifications };
