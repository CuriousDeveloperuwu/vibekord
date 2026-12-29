import { ContentHeader } from '@/components/content-header';
import { ContentHeaderTitle } from '@/components/content-header/content-header-title';
import {
  useSharedServices,
  useSharedServiceUsers
} from '@/features/server/shared-services/hooks';
import { getDesktopApi } from '@/helpers/desktop-api';
import { Alert, AlertDescription, Button } from '@sharkord/ui';
import { MonitorUp } from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { DirectPreference } from './direct-preference';
import { Notifications } from './notifications';
import { OtherService } from './other-service';
import { OwnService } from './own-service';
import { Section } from './section';

const SharedServices = memo(() => {
  const { t } = useTranslation('sidebar');
  const state = useSharedServices();
  const users = useSharedServiceUsers();
  const desktopApi = getDesktopApi();
  const isSupported = !!desktopApi?.openShareService;

  const handleShare = useCallback(async () => {
    try {
      await desktopApi?.openShareService?.(users);
    } catch {
      toast.error(t('failedShareService'));
    }
  }, [desktopApi, users, t]);

  if (!state) return null;

  const { canShare, canUse, direct, services } = state;
  const canConnectDirectly = !!direct && !!desktopApi?.setDirectConnection;
  const own = services.filter(({ isOwn }) => isOwn);
  const others = services.filter(({ isOwn }) => !isOwn);

  return (
    <>
      <ContentHeader>
        <ContentHeaderTitle icon={<MonitorUp />}>
          {t('sharedServices')}
        </ContentHeaderTitle>
      </ContentHeader>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="max-w-lg text-sm text-muted-foreground">
              {t('sharedServicesDescription')}
            </p>
            {canShare && isSupported && (
              <Button onClick={handleShare}>{t('shareService')}</Button>
            )}
          </div>
          {!isSupported && (
            <Alert variant="info">
              <AlertDescription>
                {t('sharedServicesNeedDesktop')}
              </AlertDescription>
            </Alert>
          )}
          {own.length > 0 && (
            <Section title={t('youAreSharing')}>
              {own.map((service) => (
                <OwnService key={service.id} service={service} />
              ))}
            </Section>
          )}
          <Section title={t('sharedByOthers')}>
            {others.length === 0 && (
              <p className="rounded-lg border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
                {t('noSharedServices')}
              </p>
            )}
            {others.map((service) => (
              <OtherService
                key={service.id}
                service={service}
                canConnect={canUse && isSupported}
              />
            ))}
          </Section>
          {canUse && canConnectDirectly && <DirectPreference />}
          <Notifications />
        </div>
      </div>
    </>
  );
});

export { SharedServices };
