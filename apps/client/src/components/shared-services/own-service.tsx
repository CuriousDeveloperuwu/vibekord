import {
  useOwnSharedService,
  useSharedServicesDirect
} from '@/features/server/shared-services/hooks';
import { useUserById } from '@/features/server/users/hooks';
import { getDesktopApi } from '@/helpers/desktop-api';
import { getTRPCClient } from '@/lib/trpc';
import { getTrpcError, type TSharedService } from '@sharkord/shared';
import { Button } from '@sharkord/ui';
import { memo, Suspense, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { AllowDirect } from './allow-direct';
import { LazyGarage } from './lazy-garage';
import { ServiceCard } from './service-card';
import { useGuestNames } from './use-guest-names';

type TConnectedUserProps = {
  serviceId: string;
  userId: number;
  // undefined while there is only one way
  isDirect?: boolean;
};

const ConnectedUser = memo(
  ({ serviceId, userId, isDirect }: TConnectedUserProps) => {
    const { t } = useTranslation('sidebar');
    const user = useUserById(userId);

    const handleRemove = useCallback(async () => {
      try {
        const trpc = getTRPCClient();

        await trpc.sharedServices.removeUser.mutate({ serviceId, userId });
      } catch (error) {
        toast.error(getTrpcError(error, t('failedRemoveServiceUser')));
      }
    }, [serviceId, userId, t]);

    return (
      <li className="flex items-center justify-between gap-4">
        <span className="min-w-0">
          <span className="block truncate text-sm">{user?.name}</span>
          {isDirect !== undefined && (
            <span className="block text-xs text-muted-foreground">
              {isDirect ? t('routeDirect') : t('routeServer')}
            </span>
          )}
        </span>
        <Button variant="ghost" size="sm" onClick={handleRemove}>
          {t('removeServiceUser')}
        </Button>
      </li>
    );
  }
);

type TOwnServiceProps = {
  service: TSharedService;
};

const OwnService = memo(({ service }: TOwnServiceProps) => {
  const { t } = useTranslation('sidebar');
  const { id, connectedUserIds } = service;
  const guestNames = useGuestNames(connectedUserIds);
  const canConnectDirectly = useSharedServicesDirect();
  const ownService = useOwnSharedService(id);
  const directUserIds = ownService?.directUserIds ?? [];
  const isDirectAllowed = ownService?.isDirectAllowed ?? false;
  const isDirect =
    connectedUserIds.length === 0
      ? isDirectAllowed
      : connectedUserIds.every((userId) => directUserIds.includes(userId));

  const handleStop = useCallback(() => {
    const desktopApi = getDesktopApi();

    desktopApi?.stopSharedService?.(id).catch(() => {
      toast.error(t('failedStopService'));
    });
  }, [id, t]);

  return (
    <ServiceCard
      service={service}
      summary={
        guestNames.length === 0 ? t('nobodyConnected') : guestNames.join(', ')
      }
      action={
        <Button variant="destructive" size="sm" onClick={handleStop}>
          {t('stopSharing')}
        </Button>
      }
    >
      <Suspense fallback={<div className="aspect-video" />}>
        <LazyGarage guests={connectedUserIds.length} isDirect={isDirect} />
      </Suspense>
      <div className="border-t border-border px-4 py-2">
        {connectedUserIds.length === 0 ? (
          <p className="py-1.5 text-sm text-muted-foreground">
            {t('nobodyConnected')}
          </p>
        ) : (
          <ul className="space-y-1">
            {connectedUserIds.map((userId) => (
              <ConnectedUser
                key={userId}
                serviceId={id}
                userId={userId}
                isDirect={
                  canConnectDirectly
                    ? directUserIds.includes(userId)
                    : undefined
                }
              />
            ))}
          </ul>
        )}
      </div>
      {canConnectDirectly && (
        <div className="border-t border-border p-4">
          <AllowDirect serviceId={id} isAllowed={isDirectAllowed} />
        </div>
      )}
    </ServiceCard>
  );
});

export { OwnService };
