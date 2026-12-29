import type { TDesktopSharedServiceTarget } from '@sharkord/shared';
import type { BrowserWindow } from 'electron';
import type { TServer } from '../../shared/types';
import { showConfirmDialog } from '../dialogs/show-confirm-dialog';
import { i18n } from '../i18n';
import type { TServerController } from './server-controller';

const confirmSharedServices = async (
  win: BrowserWindow,
  controller: TServerController,
  server: TServer,
  { name, userName, ports }: TDesktopSharedServiceTarget
) => {
  if (controller.areSharedServicesAllowed(server.id)) return true;

  const { selectedId } = controller.getState();

  // a server in the background must not ask over another one
  if (selectedId !== server.id) return false;

  const { isConfirmed } = await showConfirmDialog(win, {
    type: 'question',
    message: i18n.t('sharedServiceDialog.title', { name: server.name }),
    detail: i18n.t('sharedServiceDialog.message', {
      address: new URL(server.url).host,
      service: name,
      user: userName,
      ports: ports
        .map(({ protocol, port }) => `${protocol.toUpperCase()} ${port}`)
        .join(', ')
    }),
    confirmLabel: i18n.t('sharedServiceDialog.allow'),
    cancelLabel: i18n.t('sharedServiceDialog.deny')
  });

  if (isConfirmed) controller.allowSharedServices(server.id);

  return isConfirmed;
};

export { confirmSharedServices };
