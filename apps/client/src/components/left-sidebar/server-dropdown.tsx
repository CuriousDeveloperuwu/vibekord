import { openDialog, requestConfirmation } from '@/features/dialogs/actions';
import { openServerScreen } from '@/features/server-screens/actions';
import { disconnectFromServer } from '@/features/server/actions';
import { getDesktopApi } from '@/helpers/desktop-api';
import { Permission, TestId } from '@sharkord/shared';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@sharkord/ui';
import { Menu } from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../dialogs/dialogs';
import { Protect } from '../protect';
import { ServerScreen } from '../server-screens/screens';
import { SERVER_SETTINGS_PERMISSIONS } from '../server-screens/server-settings/permissions';
import { ServerListMenuItem } from './server-list-menu-item';

const ServerDropdownMenu = memo(() => {
  const { t } = useTranslation('sidebar');
  const handleServerSettings = useCallback(() => {
    const desktopApi = getDesktopApi();
    if (desktopApi?.openServerSettings) {
      desktopApi.openServerSettings().catch(() => {
        openServerScreen(ServerScreen.SERVER_SETTINGS);
      });
      return;
    }
    openServerScreen(ServerScreen.SERVER_SETTINGS);
  }, []);

  const handleDisconnectClick = useCallback(async () => {
    const confirmed = await requestConfirmation({
      title: t('disconnectConfirmTitle'),
      message: t('disconnectConfirmMsg'),
      confirmLabel: t('disconnect'),
      variant: 'danger'
    });

    if (confirmed) {
      disconnectFromServer();
    }
  }, [t]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          data-testid={TestId.SERVER_MENU_TRIGGER}
          variant="ghost"
          size="icon"
        >
          <Menu className="h-4 w-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>{t('server')}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <Protect permission={Permission.MANAGE_CATEGORIES}>
          <DropdownMenuItem
            data-testid={TestId.SERVER_MENU_ADD_CATEGORY}
            onClick={() => openDialog(Dialog.CREATE_CATEGORY)}
          >
            {t('addCategory')}
          </DropdownMenuItem>
        </Protect>
        <Protect permission={SERVER_SETTINGS_PERMISSIONS}>
          <DropdownMenuItem
            data-testid={TestId.SERVER_MENU_SERVER_SETTINGS}
            onClick={handleServerSettings}
          >
            {t('serverSettings')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </Protect>
        <ServerListMenuItem />
        <DropdownMenuItem
          data-testid={TestId.SERVER_MENU_DISCONNECT}
          onClick={handleDisconnectClick}
          className="text-destructive focus:text-destructive"
        >
          {t('disconnect')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});

export { ServerDropdownMenu };
