import { z } from 'zod';
import { IpcChannel } from '../../shared/constants';
import { defineIpc } from './define-ipc';
import { handleIpc } from './handle-ipc';
import type { TIpcContext } from './types';

const endSharedServiceCall = defineIpc({
  channel: IpcChannel.END_SHARED_SERVICE,
  args: z.tuple([z.string().max(200), z.string().max(200)]),
  result: z.void()
});

const registerEndSharedService = ({ controller, isShell }: TIpcContext) => {
  handleIpc(
    endSharedServiceCall,
    (serverId, serviceId) => controller.endSharedService(serverId, serviceId),
    isShell
  );
};

export { endSharedServiceCall, registerEndSharedService };
