import { setSharedServicesOpen } from '@/features/server/shared-services/actions';
import {
  useSharedServices,
  useSharedServicesOpen
} from '@/features/server/shared-services/hooks';
import { TestId } from '@sharkord/shared';
import { cn, Tooltip } from '@sharkord/ui';
import { MonitorUp, X } from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';

const SharedServicesButton = memo(() => {
  const { t } = useTranslation('sidebar');
  const state = useSharedServices();
  const isOpen = useSharedServicesOpen();

  const handleToggle = useCallback(() => {
    setSharedServicesOpen(!isOpen);
  }, [isOpen]);

  if (!state) return null;

  const { services } = state;

  return (
    <Tooltip
      content={isOpen ? t('closeSharedServices') : t('openSharedServices')}
    >
      <button
        type="button"
        data-testid={TestId.SHARED_SERVICES_TOGGLE}
        onClick={handleToggle}
        className={cn(
          'flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground',
          isOpen &&
            'bg-accent text-accent-foreground ring-1 ring-inset ring-primary/30'
        )}
      >
        <MonitorUp className="h-4 w-4" />
        <span className="flex-1 text-left">{t('sharedServices')}</span>
        {isOpen && <X className="h-4 w-4" />}
        {services.length > 0 && (
          <span className="text-xs tabular-nums">{services.length}</span>
        )}
      </button>
    </Tooltip>
  );
});

export { SharedServicesButton };
