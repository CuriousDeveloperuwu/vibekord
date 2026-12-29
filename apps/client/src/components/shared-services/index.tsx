import { ContentHeader } from '@/components/content-header';
import { ContentHeaderTitle } from '@/components/content-header/content-header-title';
import { useSharedServices } from '@/features/server/shared-services/hooks';
import { useOwnUserId, useUsers } from '@/features/server/users/hooks';
import { getDesktopApi } from '@/helpers/desktop-api';
import { Alert, AlertDescription, Button } from '@sharkord/ui';
import { MonitorUp } from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Service } from './service';

const SharedServices = memo(() => {
  const { t } = useTranslation('sidebar');
  const state = useSharedServices();
  const users = useUsers();
  const ownUserId = useOwnUserId();
  const desktopApi = getDesktopApi();
  const isSupported = !!desktopApi?.openShareService;

  const handleShare = useCallback(async () => {
    const others = users
      .filter(({ id, banned }) => id !== ownUserId && !banned)
      .map(({ id, name }) => ({ id, name }));

    try {
      await desktopApi?.openShareService?.(others);
    } catch {
      toast.error(t('failedShareService'));
    }
  }, [desktopApi, users, ownUserId, t]);

  if (!state) return null;

  const { canShare, canUse, services } = state;

  return (
    <>
      <ContentHeader>
        <ContentHeaderTitle icon={<MonitorUp />}>
          {t('sharedServices')}
        </ContentHeaderTitle>
      </ContentHeader>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-4">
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
          {services.length === 0 && (
            <p className="py-12 text-center text-sm text-muted-foreground">
              {t('noSharedServices')}
            </p>
          )}
          {services.map((service) => (
            <Service
              key={service.id}
              service={service}
              canConnect={canUse && isSupported}
            />
          ))}
        </div>
      </div>
    </>
  );
});

export { SharedServices };
