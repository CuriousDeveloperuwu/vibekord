import { Button, IconButton, Label, SettingsSection } from '@sharkord/ui';
import { XIcon } from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { TActiveTunnel, TServer } from '../../shared/types';

type TTunnelRowProps = {
  tunnel: TActiveTunnel;
};

const TunnelRow = memo(({ tunnel }: TTunnelRowProps) => {
  const { t } = useTranslation();
  const { serverId, pluginId, tunnelId, usualPort } = tunnel;

  const handleClose = useCallback(() => {
    window.desktop.closeTunnel(serverId, pluginId, tunnelId);
  }, [serverId, pluginId, tunnelId]);

  return (
    <div className="flex items-center justify-between gap-4 pl-4">
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-sm">
          {`localhost:${tunnel.port} · ${tunnel.name}`}
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {`${tunnel.pluginName} · ${t('settings.tunnelConnections', { count: tunnel.connections })}`}
        </span>
        {usualPort !== undefined && (
          <span className="text-xs text-destructive">
            {t('settings.tunnelUsualPort', { port: usualPort })}
          </span>
        )}
      </div>
      <IconButton
        variant="ghost"
        icon={XIcon}
        title={t('settings.closeTunnel')}
        onClick={handleClose}
      />
    </div>
  );
});

type TTunnelServerProps = {
  serverId: string;
  serverName: string;
  tunnels: TActiveTunnel[];
};

const TunnelServer = memo(
  ({ serverId, serverName, tunnels }: TTunnelServerProps) => {
    const { t } = useTranslation();

    const handleRevoke = useCallback(() => {
      window.desktop.revokeTunnels(serverId);
    }, [serverId]);

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-4">
          <Label className="truncate">{serverName}</Label>
          <Button variant="outline" size="sm" onClick={handleRevoke}>
            {t('settings.revokeTunnels')}
          </Button>
        </div>
        {tunnels.map((tunnel) => (
          <TunnelRow
            key={`${tunnel.pluginId} ${tunnel.tunnelId}`}
            tunnel={tunnel}
          />
        ))}
      </div>
    );
  }
);

type TTunnelSettingsProps = {
  servers: TServer[];
  tunnelAllowedIds: string[];
  tunnels: TActiveTunnel[];
};

const TunnelSettings = memo(
  ({ servers, tunnelAllowedIds, tunnels }: TTunnelSettingsProps) => {
    const { t } = useTranslation();

    return (
      <SettingsSection
        title={t('settings.tunnels')}
        description={t('settings.tunnelsDescription')}
      >
        {tunnelAllowedIds.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t('settings.noTunnels')}
          </p>
        )}
        {servers
          .filter(({ id }) => tunnelAllowedIds.includes(id))
          .map(({ id, name }) => (
            <TunnelServer
              key={id}
              serverId={id}
              serverName={name}
              tunnels={tunnels.filter(({ serverId }) => serverId === id)}
            />
          ))}
      </SettingsSection>
    );
  }
);

export { TunnelSettings };
