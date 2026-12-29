import type {
  TDesktopSharedServiceUser,
  TSharedServicePort
} from '@sharkord/shared';
import { Button } from '@sharkord/ui';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { TSavedService, TServiceCandidate } from '../../shared/types';
import { getSavedStatus } from './saved-status';
import { formatGamePort, ServiceRow } from './service-row';

type TSavedRowProps = {
  service: TSavedService;
  users: TDesktopSharedServiceUser[];
  candidates: TServiceCandidate[] | undefined;
  sharedPorts: TSharedServicePort[];
  isSharing: boolean;
  onEdit: (service: TSavedService, candidate?: TServiceCandidate) => void;
  onShare: (service: TSavedService) => void;
};

const SavedRow = memo(
  ({
    service,
    users,
    candidates,
    sharedPorts,
    isSharing,
    onEdit,
    onShare
  }: TSavedRowProps) => {
    const { t } = useTranslation();
    const { name, game, ports, allowedUserIds } = service;
    const status = getSavedStatus(service, candidates, sharedPorts);
    const candidate = status.type === 'changed' ? status.candidate : undefined;
    const allowedNames = users
      .filter(({ id }) => allowedUserIds?.includes(id))
      .map((user) => user.name);
    // everybody it was meant for has left
    const isNobodyLeft = !!allowedUserIds && allowedNames.length === 0;
    const isChoiceNeeded = !!candidate || isNobodyLeft;
    const canShare = ['ready', 'manual', 'changed'].includes(status.type);

    const handleEdit = useCallback(
      () => onEdit(service, candidate),
      [onEdit, service, candidate]
    );

    const handleShare = useCallback(() => {
      if (isChoiceNeeded) {
        onEdit(service, candidate);
      } else {
        onShare(service);
      }
    }, [isChoiceNeeded, onEdit, onShare, service, candidate]);

    const details = [
      t(`shareService.status.${status.type}`, {
        port: formatGamePort(ports)
      }),
      allowedUserIds
        ? t('shareService.privateFor', { names: allowedNames.join(', ') })
        : t('shareService.public')
    ];

    return (
      <ServiceRow name={name} game={game} details={details}>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('shareService.editService', { name })}
          onClick={handleEdit}
        >
          {t('shareService.edit')}
        </Button>
        {canShare && (
          <Button size="sm" onClick={handleShare} disabled={isSharing}>
            {t('shareService.share')}
          </Button>
        )}
      </ServiceRow>
    );
  }
);

type TSavedServicesProps = Omit<TSavedRowProps, 'service'> & {
  saved: TSavedService[];
};

const SavedServices = memo(({ saved, ...props }: TSavedServicesProps) => {
  const { t } = useTranslation();

  if (saved.length === 0) return null;

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">{t('shareService.saved')}</h2>
      <ul className="space-y-2">
        {saved.map((service) => (
          <SavedRow key={service.id} service={service} {...props} />
        ))}
      </ul>
    </section>
  );
});

export { SavedServices };
