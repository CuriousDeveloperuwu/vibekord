import type { TDesktopDirectConnection } from '@sharkord/shared';
import { Server, Zap } from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { RouteButton } from './route-button';
import { useRouteChange } from './use-route-change';

type TRouteProps = {
  serviceId: string;
  hostName: string;
  direct: TDesktopDirectConnection;
};

/** how the traffic gets to the other computer, it can change while playing */
const Route = memo(({ serviceId, hostName, direct }: TRouteProps) => {
  const { t } = useTranslation('sidebar');
  const { isWanted, isOtherWilling, status } = direct;
  const { isChanging, chooseServer, chooseDirect } = useRouteChange(serviceId);
  const isDirectChosen = isWanted && isOtherWilling;

  let text = t('serviceIpHidden', { name: hostName });

  if (status === 'active') {
    text = t('directIpHint', { name: hostName });
  } else if (status === 'connecting') {
    text = t('directConnecting');
  } else if (status === 'failed') {
    text = t('directFailed');
  }

  return (
    <div className="space-y-2 px-4">
      <div className="flex flex-wrap gap-2">
        <RouteButton
          icon={Server}
          title={t('routeServer')}
          description={t('routeServerDescription')}
          isActive={!isDirectChosen}
          isDisabled={isChanging}
          onClick={chooseServer}
        />
        <RouteButton
          icon={Zap}
          title={t('routeDirect')}
          description={
            isOtherWilling
              ? t('routeDirectDescription')
              : t('routeDirectNotAllowed', { name: hostName })
          }
          isActive={isDirectChosen}
          isDisabled={isChanging || !isOtherWilling}
          onClick={chooseDirect}
        />
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {text}
      </p>
    </div>
  );
});

export { Route };
