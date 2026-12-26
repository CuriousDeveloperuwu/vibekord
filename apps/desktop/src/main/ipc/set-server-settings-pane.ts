import { z } from 'zod';
import { IpcChannel } from '../../shared/constants';
import { defineIpc } from './define-ipc';
import { handleIpc } from './handle-ipc';
import type { TIpcContext } from './types';

const coordinate = z.number().int().min(0).max(65535);
const setServerSettingsPaneCall = defineIpc({
  channel: IpcChannel.SET_SERVER_SETTINGS_PANE,
  args: z.tuple([
    z
      .object({
        id: z.string().min(1).max(512),
        mode: z.enum(['account', 'admin']),
        section: z.string().min(1).max(250).nullable(),
        bounds: z.object({
          x: coordinate,
          y: coordinate,
          width: coordinate,
          height: coordinate
        })
      })
      .nullable()
  ]),
  result: z.void()
});

const confirmLeaveServerSettingsCall = defineIpc({
  channel: IpcChannel.CONFIRM_LEAVE_SERVER_SETTINGS,
  args: z.tuple([]),
  result: z.boolean()
});

const registerConfirmLeaveServerSettings = ({
  controller,
  isShell
}: TIpcContext) => {
  handleIpc(
    confirmLeaveServerSettingsCall,
    controller.confirmLeaveServerSettings,
    isShell
  );
};

const registerSetServerSettingsPane = ({
  controller,
  isShell
}: TIpcContext) => {
  handleIpc(
    setServerSettingsPaneCall,
    controller.setServerSettingsPane,
    isShell
  );
};

export {
  confirmLeaveServerSettingsCall,
  registerConfirmLeaveServerSettings,
  registerSetServerSettingsPane,
  setServerSettingsPaneCall
};
