import type { TDesktopTunnelRequest } from '@sharkord/shared';
import type { BrowserWindow } from 'electron';
import type { TServer } from '../../shared/types';
import { showConfirmDialog } from '../dialogs/show-confirm-dialog';
import { i18n } from '../i18n';
import type { TServerController } from './server-controller';

// the plugin named here is what the page says, every plugin of a server runs in the same
// page. what the user allows is the server
const confirmTunnels = async (
  win: BrowserWindow,
  controller: TServerController,
  server: TServer,
  { pluginName, name }: TDesktopTunnelRequest,
  port: number | undefined
) => {
  if (controller.areTunnelsAllowed(server.id)) return true;
  // a server in the background must not ask over another one
  if (controller.getState().selectedId !== server.id) return false;

  const { isConfirmed } = await showConfirmDialog(win, {
    type: 'question',
    message: i18n.t('tunnelDialog.title', { name: server.name }),
    detail: i18n.t('tunnelDialog.message', {
      address: new URL(server.url).host,
      plugin: pluginName,
      service: name,
      port: port ?? i18n.t('tunnelDialog.anyPort')
    }),
    confirmLabel: i18n.t('tunnelDialog.allow'),
    cancelLabel: i18n.t('tunnelDialog.deny')
  });

  if (isConfirmed) controller.allowTunnels(server.id);

  return isConfirmed;
};

export { confirmTunnels };
