import { Dialog } from '@/components/dialogs/dialogs';
import type { TScreenShareChoice } from '@/components/dialogs/screen-share-options/types';
import type { TRequestImageCrop } from '@/helpers/crop-image';
import { getDesktopApi } from '@/helpers/desktop-api';
import type { TDeviceSettings } from '@/types';
import type { TGenericObject } from '@sharkord/shared';
import { store } from '../store';
import { dialogInfoSelector } from './selectors';
import { dialogSliceActions } from './slice';

export const openDialog = (dialog: Dialog, props?: TGenericObject) => {
  store.dispatch(dialogSliceActions.openDialog({ dialog, props }));
};

export const toggleDialog = (dialog: Dialog) => {
  const { openDialog: current, isOpen } = dialogInfoSelector(store.getState());

  if (isOpen && current === dialog) {
    closeDialogs();

    return;
  }

  openDialog(dialog);
};

export const closeDialogs = () => {
  store.dispatch(dialogSliceActions.setClosing(true));

  // allow fade out animation to complete before stopping rendering, otherwise it looks choppy
  setTimeout(() => {
    const { closing } = dialogInfoSelector(store.getState());

    // a dialog opened during the fade out cancels the close, it must not be torn down with
    // the one that was leaving
    if (!closing) return;

    store.dispatch(dialogSliceActions.closeDialogs());

    setTimeout(() => {
      // https://github.com/radix-ui/primitives/issues/1241
      // remove this after radix fixes the bug
      document.body.style.pointerEvents = '';
    }, 0);
  }, 150);
};

export const requestConfirmation = async ({
  title,
  message,
  confirmLabel,
  cancelLabel,
  variant = 'info',
  onConfirm,
  onCancel
}: {
  title?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'info';
  onConfirm?: () => void;
  onCancel?: () => void;
}): Promise<boolean> => {
  return new Promise((resolve) => {
    openDialog(Dialog.CONFIRM_ACTION, {
      title,
      message,
      confirmLabel,
      cancelLabel,
      variant,
      onConfirm: () => {
        onConfirm?.();
        closeDialogs();
        resolve(true);
      },
      onCancel: () => {
        onCancel?.();
        closeDialogs();
        resolve(false);
      }
    });
  });
};

export const requestTextInput = async ({
  title,
  message,
  warning,
  warningUserIds,
  confirmLabel,
  cancelLabel,
  type = 'text',
  allowEmpty = false,
  autoClose = true
}: {
  title?: string;
  message?: string;
  warning?: string;
  warningUserIds?: number[];
  type?: 'text' | 'password';
  confirmLabel?: string;
  cancelLabel?: string;
  allowEmpty?: boolean;
  autoClose?: boolean;
}): Promise<string | undefined | null> => {
  return new Promise((resolve) => {
    openDialog(Dialog.TEXT_INPUT, {
      title,
      message,
      warning,
      warningUserIds,
      confirmLabel,
      cancelLabel,
      allowEmpty,
      type,
      onConfirm: (text: string) => {
        if (autoClose) {
          closeDialogs();
        }

        resolve(text);
      },
      onCancel: () => {
        resolve(null);
      }
    });
  });
};

export const resetDialogs = () => {
  store.dispatch(dialogSliceActions.resetDialogs());
};

let screenShareRequestId = 0;

export const requestScreenShareOptions = async ({
  settings,
  nativeAvailable = false,
  rememberEngine = true,
  isCurrent = () => true
}: {
  settings: TDeviceSettings;
  nativeAvailable?: boolean;
  rememberEngine?: boolean;
  isCurrent?: () => boolean;
}): Promise<TScreenShareChoice | null> => {
  const desktop = getDesktopApi();
  const defaultEngine = nativeAvailable
    ? await desktop?.getDefaultScreenShareEngine?.().catch(() => undefined)
    : undefined;
  return new Promise((resolve) => {
    if (!isCurrent()) {
      resolve(null);
      return;
    }
    const key = `screen-share-${++screenShareRequestId}`;
    let settled = false;
    const subscription: { unsubscribe?: () => void } = {};
    const ownsDialog = () => {
      const info = dialogInfoSelector(store.getState());
      return (
        info.openDialog === Dialog.SCREEN_SHARE_OPTIONS &&
        info.props.key === key
      );
    };
    const finish = (choice: TScreenShareChoice | null, close: boolean) => {
      if (settled) return;
      settled = true;
      subscription.unsubscribe?.();
      if (close && ownsDialog()) closeDialogs();
      resolve(choice);
    };
    openDialog(Dialog.SCREEN_SHARE_OPTIONS, {
      key,
      settings,
      nativeAvailable,
      rememberEngine,
      defaultEngine,
      onConfirm: (chosen: TScreenShareChoice) =>
        finish(ownsDialog() && isCurrent() ? chosen : null, true),
      onCancel: () => finish(null, true)
    });
    const reconcile = () => {
      const info = dialogInfoSelector(store.getState());
      if (!ownsDialog() || !info.isOpen || info.closing) finish(null, false);
      else if (!isCurrent()) finish(null, true);
    };
    subscription.unsubscribe = store.subscribe(reconcile);
    reconcile();
  });
};

export const requestImageCrop: TRequestImageCrop = ({
  file,
  shape,
  aspect
}) => {
  return new Promise((resolve) => {
    openDialog(Dialog.IMAGE_CROP, {
      file,
      shape,
      aspect,
      onConfirm: (cropped: File) => {
        closeDialogs();
        resolve(cropped);
      },
      onCancel: () => {
        closeDialogs();
        resolve(null);
      }
    });
  });
};
