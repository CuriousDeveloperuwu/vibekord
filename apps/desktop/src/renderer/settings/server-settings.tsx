import { Button, Spinner } from '@sharkord/ui';
import { memo, useCallback, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { TServer, TServersState } from '../../shared/types';

type TServerSettingsProps = {
  servers: TServer[];
  selectedServerId: string | null;
  onSelectServer: (id: string) => void;
  initialMode: TServersState['settingsMode'];
  statuses: TServersState['statuses'];
};

const ServerSettings = memo(
  ({
    servers,
    selectedServerId,
    onSelectServer,
    initialMode,
    statuses
  }: TServerSettingsProps) => {
    const { t } = useTranslation();
    const slot = useRef<HTMLDivElement>(null);
    const server =
      servers.find(({ id }) => id === selectedServerId) ?? servers[0];
    const serverId = server?.id;
    const mode = initialMode;
    const status = serverId ? statuses[serverId] : undefined;

    const selectServer = useCallback(
      async (event: React.ChangeEvent<HTMLSelectElement>) => {
        const id = event.target.value;
        if (await window.desktop.confirmLeaveServerSettings())
          onSelectServer(id);
      },
      [onSelectServer]
    );

    const retry = useCallback(() => {
      if (serverId) window.desktop.retryServer(serverId).catch(console.error);
    }, [serverId]);

    useLayoutEffect(() => {
      const element = slot.current;
      if (!element || !serverId) return;

      const resize = () => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        const x = Math.max(0, Math.ceil(left));
        const y = Math.max(0, Math.ceil(top));
        window.desktop
          .setServerSettingsPane({
            id: serverId,
            mode,
            bounds: {
              x,
              y,
              width: Math.max(0, Math.floor(right) - x),
              height: Math.max(0, Math.floor(bottom) - y)
            }
          })
          .catch(console.error);
      };

      const observer = new ResizeObserver(resize);
      observer.observe(element);
      window.addEventListener('resize', resize);
      resize();

      return () => {
        observer.disconnect();
        window.removeEventListener('resize', resize);
      };
    }, [serverId, mode]);

    useLayoutEffect(
      () => () => {
        window.desktop.setServerSettingsPane(null).catch(console.error);
      },
      []
    );

    if (!server)
      return (
        <p className="p-4 text-sm text-muted-foreground">
          {t('settings.noServers')}
        </p>
      );

    return (
      <>
        <label className="flex shrink-0 items-center gap-3 border-b px-4 py-3 text-sm">
          {t('settings.server')}
          <select
            className="min-w-0 max-w-full rounded-md border bg-background px-2 py-1 text-foreground"
            value={server.id}
            onChange={selectServer}
          >
            {servers.map(({ id, name, url }) => (
              <option key={id} value={id}>
                {name} ({url})
              </option>
            ))}
          </select>
        </label>
        <div
          ref={slot}
          className="flex min-h-0 flex-1 items-center justify-center"
        >
          {status === 'error' && (
            <Button onClick={retry}>{t('serverPlaceholder.retry')}</Button>
          )}
          {(status === 'loading' || status === 'idle') && <Spinner />}
        </div>
      </>
    );
  }
);

export { ServerSettings };
