import { z } from 'zod';
import { IpcChannel } from '../../shared/constants';
import type { TNativeEncoderReport } from '../../shared/native-encoder';
import { defineIpc } from './define-ipc';
import { handleIpc } from './handle-ipc';
import type { TIpcContext } from './types';

const getNativeEncoderReportCall = defineIpc({
  channel: IpcChannel.GET_NATIVE_ENCODER_REPORT,
  args: z.tuple([]),
  result: z.custom<TNativeEncoderReport>()
});

const registerGetNativeEncoderReport = ({ isShell }: TIpcContext) => {
  handleIpc(
    getNativeEncoderReportCall,
    async () => {
      const { getNativeEncoderReport } =
        await import('../screen-share/native-capture');
      return getNativeEncoderReport();
    },
    isShell
  );
};

export { getNativeEncoderReportCall, registerGetNativeEncoderReport };
