import type { TActivePluginPage } from '@/features/server/types';
import {
  closePluginPopout,
  focusPluginPopout,
  setPluginPopoutParams
} from '@/helpers/plugin-popouts';
import { Button } from '@sharkord/ui';
import { memo, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

type TPopoutPlaceholderProps = {
  popoutKey: string;
  params: TActivePluginPage['params'];
};

const PopoutPlaceholder = memo(
  ({ popoutKey, params }: TPopoutPlaceholderProps) => {
    const { t } = useTranslation('topbar');

    useEffect(() => {
      // opened again with something to show, such as an invite to a game
      if (params) setPluginPopoutParams(popoutKey, params);
    }, [popoutKey, params]);

    const handleShow = useCallback(
      () => focusPluginPopout(popoutKey),
      [popoutKey]
    );

    const handleBringBack = useCallback(
      () => closePluginPopout(popoutKey),
      [popoutKey]
    );

    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 bg-background p-4 text-center">
        <p className="text-sm text-muted-foreground">
          {t('pluginPopoutActive')}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={handleShow}>{t('showPluginPopout')}</Button>
          <Button variant="outline" onClick={handleBringBack}>
            {t('closePluginPopout')}
          </Button>
        </div>
      </div>
    );
  }
);

export { PopoutPlaceholder };
