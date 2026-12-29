import type { BrowserWindow } from 'electron';
import type { TServer } from '../../shared/types';
import { showConfirmDialog } from '../dialogs/show-confirm-dialog';
import { i18n } from '../i18n';
import type { TServerController } from './server-controller';

const confirmDirectConnections = async (
  win: BrowserWindow,
  controller: TServerController,
  { id, name }: TServer
) => {
  if (controller.areDirectConnectionsAllowed(id)) return true;

  const { selectedId } = controller.getState();

  // a server in the background must not ask over another one
  if (selectedId !== id) return false;

  const { isConfirmed } = await showConfirmDialog(win, {
    type: 'question',
    message: i18n.t('directConnectionDialog.title', { name }),
    detail: i18n.t('directConnectionDialog.message'),
    confirmLabel: i18n.t('directConnectionDialog.allow'),
    cancelLabel: i18n.t('directConnectionDialog.deny')
  });

  if (isConfirmed) controller.allowDirectConnections(id);

  return isConfirmed;
};

export { confirmDirectConnections };
