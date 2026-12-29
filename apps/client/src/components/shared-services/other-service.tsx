import { useSharedServiceAddress } from '@/features/server/shared-services/hooks';
import { getDesktopApi } from '@/helpers/desktop-api';
import type { TSharedService } from '@sharkord/shared';
import { Button } from '@sharkord/ui';
import { Copy } from 'lucide-react';
import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

type TAddressProps = {
  protocol: string;
  address: string;
};

const Address = memo(({ protocol, address }: TAddressProps) => {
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
    <div className="flex items-center gap-2">
      <code className="rounded bg-muted px-2 py-1 text-sm select-text">
        {address}
      </code>
      <span className="text-xs text-muted-foreground">
        {protocol.toUpperCase()}
      </span>
      <Button
        variant="ghost"
        size="sm"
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
  hostName: string;
};

const OtherService = memo(({ service, hostName }: TOtherServiceProps) => {
  const { t } = useTranslation('sidebar');
  const { id, userId, name, ports } = service;
  const address = useSharedServiceAddress(id);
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
        ports
      });

      if (result !== 'connected') toast.error(t(ERRORS[result]));
    } catch {
      toast.error(t('serviceUnreachable'));
    } finally {
      setIsConnecting(false);
    }
  }, [id, userId, hostName, name, ports, t]);

  const handleDisconnect = useCallback(() => {
    const desktopApi = getDesktopApi();

    desktopApi?.disconnectSharedService?.(id).catch(() => {
      toast.error(t('failedDisconnectService'));
    });
  }, [id, t]);

  if (!address) {
    return (
      <Button size="sm" onClick={handleConnect} disabled={isConnecting}>
        {isConnecting ? t('connectingService') : t('connectService')}
      </Button>
    );
  }

  return (
    <>
      <p className="text-sm text-muted-foreground">{t('serviceAddressHint')}</p>
      <div className="space-y-1">
        {ports.map(({ protocol, port }) => (
          <Address
            key={`${protocol} ${port}`}
            protocol={protocol}
            address={`${address}:${port}`}
          />
        ))}
      </div>
      <Button variant="outline" size="sm" onClick={handleDisconnect}>
        {t('disconnectService')}
      </Button>
    </>
  );
});

export { OtherService };
