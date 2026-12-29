import { getDesktopApi } from '@/helpers/desktop-api';
import type { TDesktopDirectConnection } from '@sharkord/shared';
import { cn } from '@sharkord/ui';
import { Server, Zap, type LucideIcon } from 'lucide-react';
import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

type TRouteButtonProps = {
  icon: LucideIcon;
  title: string;
  description: string;
  isActive: boolean;
  isDisabled: boolean;
  onClick: () => void;
};

const RouteButton = memo(
  ({
    icon: Icon,
    title,
    description,
    isActive,
    isDisabled,
    onClick
  }: TRouteButtonProps) => (
    <button
      type="button"
      aria-pressed={isActive}
      disabled={isDisabled}
      onClick={onClick}
      className={cn(
        'flex flex-[1_1_13rem] items-center gap-3 rounded-lg px-4 py-2.5 text-left disabled:opacity-60',
        isActive
          ? 'bg-primary text-primary-foreground'
          : 'text-muted-foreground enabled:hover:bg-muted'
      )}
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs">{description}</span>
      </span>
    </button>
  )
);

type TRouteProps = {
  serviceId: string;
  hostName: string;
  direct: TDesktopDirectConnection;
};

/** how the traffic gets to the other computer, it can change while playing */
const Route = memo(({ serviceId, hostName, direct }: TRouteProps) => {
  const { t } = useTranslation('sidebar');
  const { isWanted, isOtherWilling, status } = direct;
  const [isAsking, setIsAsking] = useState(false);
  const isDirectChosen = isWanted && isOtherWilling;

  const change = useCallback(
    async (isOn: boolean) => {
      const desktopApi = getDesktopApi();

      setIsAsking(true);

      try {
        await desktopApi?.setDirectConnection?.(serviceId, isOn);
      } catch {
        toast.error(t('failedChangeRoute'));
      } finally {
        setIsAsking(false);
      }
    },
    [serviceId, t]
  );

  const handleServer = useCallback(() => change(false), [change]);
  const handleDirect = useCallback(() => change(true), [change]);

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
          isDisabled={isAsking}
          onClick={handleServer}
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
          isDisabled={isAsking || !isOtherWilling}
          onClick={handleDirect}
        />
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {text}
      </p>
    </div>
  );
});

export { Route };
