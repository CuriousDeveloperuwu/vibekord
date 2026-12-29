import { Server, Zap } from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { RouteButton } from './route-button';
import { useRouteChange } from './use-route-change';

type TOwnRouteProps = {
  serviceId: string;
  isDirectAllowed: boolean;
};

/** for everyone who is connected, each of them also has to agree to the direct way */
const OwnRoute = memo(({ serviceId, isDirectAllowed }: TOwnRouteProps) => {
  const { t } = useTranslation('sidebar');
  const { isChanging, chooseServer, chooseDirect } = useRouteChange(serviceId);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <RouteButton
          icon={Server}
          title={t('routeServer')}
          description={t('routeServerDescription')}
          isActive={!isDirectAllowed}
          isDisabled={isChanging}
          onClick={chooseServer}
        />
        <RouteButton
          icon={Zap}
          title={t('routeDirect')}
          description={t('routeDirectDescription')}
          isActive={isDirectAllowed}
          isDisabled={isChanging}
          onClick={chooseDirect}
        />
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {isDirectAllowed ? t('ownRouteDirect') : t('ownRouteServer')}
      </p>
    </div>
  );
});

export { OwnRoute };
