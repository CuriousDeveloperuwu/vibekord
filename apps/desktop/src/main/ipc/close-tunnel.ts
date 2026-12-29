import { z } from 'zod';
import { IpcChannel } from '../../shared/constants';
import { defineIpc } from './define-ipc';
import { handleIpc } from './handle-ipc';
import type { TIpcContext } from './types';

const closeTunnelCall = defineIpc({
  channel: IpcChannel.CLOSE_TUNNEL,
  args: z.tuple([
    z.string().max(200),
    z.string().max(200),
    z.string().max(200)
  ]),
  result: z.void()
});

const registerCloseTunnel = ({ controller, isShell }: TIpcContext) => {
  handleIpc(
    closeTunnelCall,
    (serverId, pluginId, tunnelId) => {
      controller.closeTunnel({ serverId, pluginId, tunnelId });
    },
    isShell
  );
};

export { closeTunnelCall, registerCloseTunnel };
