import { getDesktopApi } from '@/helpers/desktop-api';
import { Group, Switch } from '@sharkord/ui';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

type TAllowDirectProps = {
  serviceId: string;
  isAllowed: boolean;
};

const AllowDirect = memo(({ serviceId, isAllowed }: TAllowDirectProps) => {
  const { t } = useTranslation('sidebar');

  const handleChange = useCallback(
    async (isOn: boolean) => {
      const desktopApi = getDesktopApi();

      try {
        await desktopApi?.setDirectConnection?.(serviceId, isOn);
      } catch {
        toast.error(t('failedChangeRoute'));
      }
    },
    [serviceId, t]
  );

  return (
    <Group
      label={t('allowDirect')}
      description={isAllowed ? t('allowDirectOn') : t('allowDirectOff')}
    >
      <Switch
        aria-label={t('allowDirect')}
        checked={isAllowed}
        onCheckedChange={handleChange}
      />
    </Group>
  );
});

export { AllowDirect };
