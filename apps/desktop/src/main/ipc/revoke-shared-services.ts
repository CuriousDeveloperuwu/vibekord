import { z } from 'zod';
import { IpcChannel } from '../../shared/constants';
import { defineIpc } from './define-ipc';
import { handleIpc } from './handle-ipc';
import type { TIpcContext } from './types';

const revokeSharedServicesCall = defineIpc({
  channel: IpcChannel.REVOKE_SHARED_SERVICES,
  args: z.tuple([z.string().max(200)]),
  result: z.void()
});

const registerRevokeSharedServices = ({ controller, isShell }: TIpcContext) => {
  handleIpc(
    revokeSharedServicesCall,
    (serverId) => {
      controller.revokeSharedServices(serverId);
    },
    isShell
  );
};

export { registerRevokeSharedServices, revokeSharedServicesCall };
