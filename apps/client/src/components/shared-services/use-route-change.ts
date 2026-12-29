import { getDesktopApi } from '@/helpers/desktop-api';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

/** the app can ask for the consent first */
const useRouteChange = (serviceId: string) => {
  const { t } = useTranslation('sidebar');
  const [isChanging, setIsChanging] = useState(false);

  const change = useCallback(
    async (isDirect: boolean) => {
      const desktopApi = getDesktopApi();

      setIsChanging(true);

      try {
        await desktopApi?.setDirectConnection?.(serviceId, isDirect);
      } catch {
        toast.error(t('failedChangeRoute'));
      } finally {
        setIsChanging(false);
      }
    },
    [serviceId, t]
  );

  const chooseServer = useCallback(() => change(false), [change]);
  const chooseDirect = useCallback(() => change(true), [change]);

  return { isChanging, chooseServer, chooseDirect };
};

export { useRouteChange };
