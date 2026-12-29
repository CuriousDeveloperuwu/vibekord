import { z } from 'zod';
import { IpcChannel } from '../../shared/constants';
import { defineIpc } from './define-ipc';
import { handleIpc } from './handle-ipc';
import type { TIpcContext } from './types';

const revokeTunnelsCall = defineIpc({
  channel: IpcChannel.REVOKE_TUNNELS,
  args: z.tuple([z.string().max(200)]),
  result: z.void()
});

const registerRevokeTunnels = ({ controller, isShell }: TIpcContext) => {
  handleIpc(
    revokeTunnelsCall,
    (serverId) => {
      controller.revokeTunnels(serverId);
    },
    isShell
  );
};

export { registerRevokeTunnels, revokeTunnelsCall };
