import { resolveServerUrl } from '@/helpers/get-file-url';
import type { TSharedService } from '@sharkord/shared';
import { Badge, Button, cn, ServiceIcon } from '@sharkord/ui';
import { ChevronDown } from 'lucide-react';
import { memo, useCallback, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

type TServiceCardProps = {
  service: TSharedService;
  // undefined for the own ones
  hostName?: string;
  // what is left of the details once they are folded away
  summary?: string;
  action?: ReactNode;
  children?: ReactNode;
};

// still folded after looking at a channel, until the service ends
const foldedIds = new Set<string>();

const ServiceCard = memo(
  ({ service, hostName, summary, action, children }: TServiceCardProps) => {
    const { t } = useTranslation('sidebar');
    const { id, name, game, icon, isRestricted } = service;
    const detailsId = useId();
    const [isFolded, setIsFolded] = useState(() => foldedIds.has(id));
    const [gamePort] = service.ports;
    const port = gamePort
      ? `${gamePort.protocol.toUpperCase()} ${gamePort.port}`
      : '';

    const hasDetails = !!children;
    const isOpen = hasDetails && !isFolded;
    const description =
      hostName === undefined
        ? t('gamePort', { port })
        : t('sharedByWithPort', { name: hostName, port });

    const handleToggle = useCallback(() => {
      if (isFolded) {
        foldedIds.delete(id);
      } else {
        foldedIds.add(id);
      }

      setIsFolded(!isFolded);
    }, [id, isFolded]);

    return (
      <article className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex flex-wrap items-center gap-3.5 p-4">
          <ServiceIcon game={game} src={icon && resolveServerUrl(icon)} />
          <div className="min-w-0 flex-[1_1_12rem]">
            <h3 className="flex items-center gap-2 font-semibold">
              <span className="truncate">{name}</span>
              {isRestricted && (
                <Badge variant="secondary">{t('privateService')}</Badge>
              )}
            </h3>
            <p className="truncate text-sm text-muted-foreground">
              {hasDetails && isFolded ? summary : description}
            </p>
          </div>
          {action}
          {hasDetails && (
            <Button
              variant="ghost"
              size="icon"
              aria-expanded={isOpen}
              aria-controls={detailsId}
              aria-label={t('serviceDetails', { name })}
              onClick={handleToggle}
            >
              <ChevronDown className={cn('h-4 w-4', isOpen && 'rotate-180')} />
            </Button>
          )}
        </div>
        <div id={detailsId}>{isOpen && children}</div>
      </article>
    );
  }
);

export { ServiceCard };
