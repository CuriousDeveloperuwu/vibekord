import { z } from 'zod';
import { IpcChannel } from '../../shared/constants';
import { defineIpc } from './define-ipc';
import { handleIpc } from './handle-ipc';
import type { TIpcContext } from './types';

const updateClientPreferencesCall = defineIpc({
  channel: IpcChannel.UPDATE_CLIENT_PREFERENCES,
  // the store drops unknown settings and invalid values
  args: z.tuple([z.record(z.string(), z.string().nullable())]),
  result: z.void()
});

const registerUpdateClientPreferences = ({
  controller,
  isShell
}: TIpcContext) => {
  handleIpc(
    updateClientPreferencesCall,
    (patch) => controller.updateClientPreferences(patch),
    isShell
  );
};

export { registerUpdateClientPreferences, updateClientPreferencesCall };
