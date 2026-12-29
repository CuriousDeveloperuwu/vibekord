import { useUserById } from '@/features/server/users/hooks';
import type { TSharedService } from '@sharkord/shared';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { OtherService } from './other-service';
import { OwnService } from './own-service';

type TServiceProps = {
  service: TSharedService;
  canConnect: boolean;
};

const Service = memo(({ service, canConnect }: TServiceProps) => {
  const { t } = useTranslation('sidebar');
  const host = useUserById(service.userId);
  const ports = service.ports
    .map(({ protocol, port }) => `${protocol.toUpperCase()} ${port}`)
    .join(', ');
  const hostName = host?.name ?? '';

  let controls = null;

  if (service.isOwn) {
    controls = <OwnService service={service} />;
  } else if (canConnect) {
    controls = <OtherService service={service} hostName={hostName} />;
  }

  return (
    <article className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div className="min-w-0">
        <h3 className="truncate font-medium">{service.name}</h3>
        <p className="truncate text-sm text-muted-foreground">
          {service.isOwn
            ? t('sharedByYou')
            : t('sharedByUser', { name: hostName })}
          {service.isRestricted && ` · ${t('sharedWithSelected')}`}
        </p>
        <p className="truncate text-xs text-muted-foreground">{ports}</p>
      </div>
      {controls}
    </article>
  );
});

export { Service };
