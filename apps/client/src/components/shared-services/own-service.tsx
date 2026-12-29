import { useUserById } from '@/features/server/users/hooks';
import { getDesktopApi } from '@/helpers/desktop-api';
import { getTRPCClient } from '@/lib/trpc';
import { getTrpcError, type TSharedService } from '@sharkord/shared';
import { Button } from '@sharkord/ui';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

type TConnectedUserProps = {
  serviceId: string;
  userId: number;
};

const ConnectedUser = memo(({ serviceId, userId }: TConnectedUserProps) => {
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
      <span className="truncate text-sm">{user?.name}</span>
      <Button variant="ghost" size="sm" onClick={handleRemove}>
        {t('removeServiceUser')}
      </Button>
    </li>
  );
});

type TOwnServiceProps = {
  service: TSharedService;
};

const OwnService = memo(({ service }: TOwnServiceProps) => {
  const { t } = useTranslation('sidebar');
  const { id, connectedUserIds } = service;

  const handleStop = useCallback(() => {
    const desktopApi = getDesktopApi();

    desktopApi?.stopSharedService?.(id).catch(() => {
      toast.error(t('failedStopService'));
    });
  }, [id, t]);

  return (
    <>
      {connectedUserIds.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('nobodyConnected')}</p>
      ) : (
        <ul className="space-y-1">
          {connectedUserIds.map((userId) => (
            <ConnectedUser key={userId} serviceId={id} userId={userId} />
          ))}
        </ul>
      )}
      <Button variant="destructive" size="sm" onClick={handleStop}>
        {t('stopSharing')}
      </Button>
    </>
  );
});

export { OwnService };
