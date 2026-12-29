import { Button, IconButton, Label, SettingsSection } from '@sharkord/ui';
import { XIcon } from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { TActiveSharedService, TServer } from '../../shared/types';

type TServiceRowProps = {
  service: TActiveSharedService;
};

const ServiceRow = memo(({ service }: TServiceRowProps) => {
  const { t } = useTranslation();
  const { serverId, serviceId, isOwn, name, address, connections } = service;

  const handleEnd = useCallback(() => {
    window.desktop.endSharedService(serverId, serviceId);
  }, [serverId, serviceId]);

  const detail = isOwn
    ? t('settings.sharedByYou', { count: connections })
    : t('settings.sharedServiceAddress', { address });

  return (
    <div className="flex items-center justify-between gap-4 pl-4">
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-sm">{name}</span>
        <span className="truncate text-xs text-muted-foreground">{detail}</span>
      </div>
      <IconButton
        variant="ghost"
        icon={XIcon}
        title={
          isOwn
            ? t('settings.stopSharedService')
            : t('settings.disconnectSharedService')
        }
        onClick={handleEnd}
      />
    </div>
  );
});

type TServiceServerProps = {
  server: TServer;
  isAllowed: boolean;
  services: TActiveSharedService[];
};

const ServiceServer = memo(
  ({ server, isAllowed, services }: TServiceServerProps) => {
    const { t } = useTranslation();

    const handleRevoke = useCallback(() => {
      window.desktop.revokeSharedServices(server.id);
    }, [server.id]);

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-4">
          <Label className="truncate">{server.name}</Label>
          {isAllowed && (
            <Button variant="outline" size="sm" onClick={handleRevoke}>
              {t('settings.revokeSharedServices')}
            </Button>
          )}
        </div>
        {services.map((service) => (
          <ServiceRow key={service.serviceId} service={service} />
        ))}
      </div>
    );
  }
);

type TSharedServiceSettingsProps = {
  servers: TServer[];
  sharedServicesAllowedIds: string[];
  sharedServices: TActiveSharedService[];
};

const SharedServiceSettings = memo(
  ({
    servers,
    sharedServicesAllowedIds,
    sharedServices
  }: TSharedServiceSettingsProps) => {
    const { t } = useTranslation();

    const listed = servers.filter(
      ({ id }) =>
        sharedServicesAllowedIds.includes(id) ||
        sharedServices.some(({ serverId }) => serverId === id)
    );

    return (
      <SettingsSection
        title={t('settings.sharedServices')}
        description={t('settings.sharedServicesDescription')}
      >
        {listed.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t('settings.noSharedServices')}
          </p>
        )}
        {listed.map((server) => (
          <ServiceServer
            key={server.id}
            server={server}
            isAllowed={sharedServicesAllowedIds.includes(server.id)}
            services={sharedServices.filter(
              ({ serverId }) => serverId === server.id
            )}
          />
        ))}
      </SettingsSection>
    );
  }
);

export { SharedServiceSettings };
