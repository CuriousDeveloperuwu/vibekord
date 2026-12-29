import { usePreferDirectServices } from '@/features/app/hooks';
import {
  useSharedServiceConnection,
  useSharedServicesDirect
} from '@/features/server/shared-services/hooks';
import { useUserById } from '@/features/server/users/hooks';
import { getDesktopApi } from '@/helpers/desktop-api';
import type { TSharedService } from '@sharkord/shared';
import { Button, cn } from '@sharkord/ui';
import { Copy } from 'lucide-react';
import { memo, Suspense, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getServiceAddresses } from './helpers';
import { LazyGarage } from './lazy-garage';
import { Route } from './route';
import { ServiceCard } from './service-card';

type TAddressProps = {
  protocols: string;
  address: string;
  isAdditional?: boolean;
};

const Address = memo(({ protocols, address, isAdditional }: TAddressProps) => {
  const { t } = useTranslation('sidebar');

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(address);
      toast.success(t('serviceAddressCopied'));
    } catch {
      toast.error(t('failedCopyServiceAddress'));
    }
  }, [address, t]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="flex items-baseline gap-2">
        <code
          className={cn('select-text', isAdditional ? 'text-sm' : 'text-lg')}
        >
          {address}
        </code>
        <span className="text-xs text-muted-foreground">{protocols}</span>
      </span>
      <Button
        size="sm"
        variant={isAdditional ? 'ghost' : 'default'}
        onClick={handleCopy}
        aria-label={t('copyServiceAddress', { address })}
      >
        <Copy className="h-4 w-4" />
        {t('copyAddress')}
      </Button>
    </div>
  );
});

const ERRORS = {
  denied: 'serviceNotAllowed',
  'ports-taken': 'servicePortsTaken',
  unreachable: 'serviceUnreachable'
} as const;

type TOtherServiceProps = {
  service: TSharedService;
  canConnect: boolean;
};

const OtherService = memo(({ service, canConnect }: TOtherServiceProps) => {
  const { t } = useTranslation('sidebar');
  const { id, userId, name, game, ports, connectedUserIds } = service;
  const host = useUserById(userId);
  const hostName = host?.name ?? '';
  const connection = useSharedServiceConnection(id);
  const canConnectDirectly = useSharedServicesDirect();
  const isDirectWanted = usePreferDirectServices();
  const { address, direct, pingMs } = connection ?? {};
  // servers from before 0.0.35-rc.6 do not tell who else is there
  const guests = Math.max(1, connectedUserIds.length);
  const [gameAddress, ...additionalAddresses] = getServiceAddresses(
    connection?.ports ?? ports
  );
  const [isConnecting, setIsConnecting] = useState(false);

  const handleConnect = useCallback(async () => {
    const desktopApi = getDesktopApi();

    if (!desktopApi?.connectSharedService) return;

    setIsConnecting(true);

    try {
      const result = await desktopApi.connectSharedService({
        serviceId: id,
        userId,
        userName: hostName,
        name,
        game,
        ports,
        isDirectWanted,
        canUseOtherPorts: true
      });

      if (result !== 'connected') toast.error(t(ERRORS[result]));
    } catch {
      toast.error(t('serviceUnreachable'));
    } finally {
      setIsConnecting(false);
    }
  }, [id, userId, hostName, name, game, ports, isDirectWanted, t]);

  const handleDisconnect = useCallback(() => {
    const desktopApi = getDesktopApi();

    desktopApi?.disconnectSharedService?.(id).catch(() => {
      toast.error(t('failedDisconnectService'));
    });
  }, [id, t]);

  let action = null;

  if (address) {
    action = (
      <Button variant="outline" size="sm" onClick={handleDisconnect}>
        {t('disconnectService')}
      </Button>
    );
  } else if (canConnect) {
    action = (
      <Button size="sm" onClick={handleConnect} disabled={isConnecting}>
        {isConnecting ? t('connectingService') : t('connectService')}
      </Button>
    );
  }

  return (
    <ServiceCard
      service={service}
      hostName={hostName}
      summary={`${address}:${gameAddress?.port}`}
      action={action}
    >
      {address && (
        <div className="mx-4 mb-4 space-y-4 rounded-lg bg-background py-4">
          <div className="space-y-2 px-4">
            <p className="text-sm text-muted-foreground">
              {t('serviceAddressHint')}
            </p>
            {gameAddress && (
              <Address
                protocols={gameAddress.protocols}
                address={`${address}:${gameAddress.port}`}
              />
            )}
            {game === 'Minecraft' && (
              <p className="text-xs text-muted-foreground">
                {t('serviceLanHint')}
              </p>
            )}
          </div>
          {additionalAddresses.length > 0 && (
            <div className="space-y-1 border-t border-border px-4 pt-3">
              <h4 className="text-sm font-medium">{t('additionalPorts')}</h4>
              <p className="text-xs text-muted-foreground">
                {t('additionalPortsDescription')}
              </p>
              {additionalAddresses.map(({ port, protocols }) => (
                <Address
                  key={port}
                  isAdditional
                  protocols={protocols}
                  address={`${address}:${port}`}
                />
              ))}
            </div>
          )}
          <Suspense fallback={<div className="aspect-video" />}>
            <LazyGarage
              guests={guests}
              isDirect={direct?.status === 'active'}
              pingMs={pingMs}
            />
          </Suspense>
          {canConnectDirectly && direct ? (
            <Route serviceId={id} hostName={hostName} direct={direct} />
          ) : (
            <p className="px-4 text-sm text-muted-foreground">
              {t('serviceIpHidden', { name: hostName })}
            </p>
          )}
        </div>
      )}
    </ServiceCard>
  );
});

export { OtherService };
