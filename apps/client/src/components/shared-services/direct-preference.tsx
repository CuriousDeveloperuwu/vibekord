import { setPreferDirectServices } from '@/features/app/actions';
import { usePreferDirectServices } from '@/features/app/hooks';
import { Group, Switch } from '@sharkord/ui';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Section } from './section';

const DirectPreference = memo(() => {
  const { t } = useTranslation('sidebar');
  const isPreferred = usePreferDirectServices();

  return (
    <Section title={t('directConnections')}>
      <div className="rounded-lg border border-border bg-card p-4">
        <Group
          label={t('preferDirect')}
          description={t('preferDirectDescription')}
        >
          <Switch
            aria-label={t('preferDirect')}
            checked={isPreferred}
            onCheckedChange={setPreferDirectServices}
          />
        </Group>
      </div>
    </Section>
  );
});

export { DirectPreference };
