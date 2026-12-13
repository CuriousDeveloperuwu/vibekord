import type { TDesktopUnreadState } from '@sharkord/shared';
import { Button, Separator } from '@sharkord/ui';
import { PanelLeftCloseIcon, PlusIcon, SettingsIcon } from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { RAIL_WIDTH } from '../shared/constants';
import type { TServer, TServerStatus } from '../shared/types';
import { ServerButton } from './server-button';

type TServerRailProps = {
  servers: TServer[];
  selectedId: string | null;
  unread: Record<string, TDesktopUnreadState>;
  statuses: Record<string, TServerStatus>;
  vibekordServers?: string[];
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
  onHide: () => void;
  onOpenSettings: () => void;
};

const ServerRail = memo(
  ({
    servers,
    selectedId,
    unread,
    statuses,
    vibekordServers,
    onSelect,
    onRemove,
    onAdd,
    onHide,
    onOpenSettings
  }: TServerRailProps) => {
    const { t } = useTranslation();

    return (
      <nav
        className="bg-sidebar flex shrink-0 flex-col items-center gap-3 overflow-y-auto py-3"
        style={{ width: RAIL_WIDTH }}
      >
        {servers.map((server) => (
          <ServerButton
            key={server.id}
            server={server}
            selected={server.id === selectedId}
            unread={unread[server.id]}
            status={statuses[server.id]}
            vibekord={vibekordServers?.includes(server.id) ?? false}
            onSelect={onSelect}
            onRemove={onRemove}
          />
        ))}
        <Separator className="w-8" />
        <Button
          variant="secondary"
          size="icon"
          className="size-12 rounded-full"
          title={t('addServerTooltip')}
          onClick={onAdd}
        >
          <PlusIcon />
        </Button>
        <div className="mt-auto flex shrink-0 flex-col items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            title={t('settings.title')}
            aria-label={t('settings.title')}
            onClick={onOpenSettings}
          >
            <SettingsIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title={t('hideServerList')}
            aria-label={t('hideServerList')}
            onClick={onHide}
            disabled={
              servers.length === 0 ||
              (selectedId !== null &&
                [
                  'loading',
                  'error',
                  'connecting',
                  'signed-out',
                  'disconnected',
                  'server-outdated',
                  'app-outdated'
                ].includes(statuses[selectedId] ?? 'idle'))
            }
          >
            <PanelLeftCloseIcon />
          </Button>
        </div>
      </nav>
    );
  }
);

export { ServerRail };
