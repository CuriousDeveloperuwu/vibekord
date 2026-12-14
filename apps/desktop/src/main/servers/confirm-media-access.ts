import type { BrowserWindow } from 'electron';
import type { TServer } from '../../shared/types';
import { showConfirmDialog } from '../dialogs/show-confirm-dialog';
import { i18n } from '../i18n';
import type { TServerController } from './server-controller';

const pending = new Map<string, Promise<boolean>>();

type TMediaAccessScope = {
  origin: string;
  isCurrent: () => boolean;
};

const askMediaAccess = async (
  win: BrowserWindow,
  controller: TServerController,
  server: TServer,
  key: string,
  persistent: boolean,
  scope?: TMediaAccessScope
) => {
  const name = persistent ? server.name : (scope?.origin ?? server.name);
  try {
    const { isConfirmed: isAllowed } = await showConfirmDialog(win, {
      type: 'question',
      message: i18n.t('mediaDialog.title', { name }),
      detail: persistent ? i18n.t('mediaDialog.message', { name }) : '',
      confirmLabel: i18n.t('mediaDialog.allow'),
      cancelLabel: i18n.t('mediaDialog.deny'),
      focusConfirm: true
    });

    if (isAllowed && (scope?.isCurrent() ?? true)) {
      if (persistent) controller.allowMedia(server.id);

      return true;
    }

    return false;
  } finally {
    pending.delete(key);
  }
};

const confirmMediaAccess = (
  win: BrowserWindow,
  controller: TServerController,
  server: TServer,
  scope?: TMediaAccessScope
) => {
  const configuredOrigin = new URL(server.url).origin;
  const origin = scope?.origin ?? configuredOrigin;
  const persistent = origin === configuredOrigin;
  if (persistent && controller.isMediaAllowed(server.id)) {
    return Promise.resolve(true);
  }

  const key = JSON.stringify([server.id, origin]);
  let request = pending.get(key);

  if (!request) {
    request = askMediaAccess(win, controller, server, key, persistent, scope);

    pending.set(key, request);
  }

  return request;
};

export { confirmMediaAccess };

export type { TMediaAccessScope };
