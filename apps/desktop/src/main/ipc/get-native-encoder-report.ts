import {
  isNativeCaptureBitrate,
  isNativeCaptureSettingsProfile
} from '@sharkord/shared';
import { z } from 'zod';
import { IpcChannel } from '../../shared/constants';
import type { TNativeEncoderReport } from '../../shared/native-encoder';
import { defineIpc } from './define-ipc';
import { handleIpc } from './handle-ipc';
import type { TIpcContext } from './types';

const getNativeEncoderReportCall = defineIpc({
  channel: IpcChannel.GET_NATIVE_ENCODER_REPORT,
  args: z.union([
    z.tuple([]),
    z.tuple([
      z.strictObject({
        requestId: z.uuid().optional(),
        profile: z.string().refine(isNativeCaptureSettingsProfile),
        bitrate: z.number().refine(isNativeCaptureBitrate),
        codec: z.enum(['h264', 'av1']).optional()
      })
    ])
  ]),
  result: z.custom<TNativeEncoderReport>()
});

const registerGetNativeEncoderReport = ({ isShell }: TIpcContext) => {
  handleIpc(
    getNativeEncoderReportCall,
    async (...[request]) => {
      const { getNativeEncoderReport } =
        await import('../screen-share/native-capture');
      return getNativeEncoderReport(request);
    },
    isShell
  );
};

const cancelNativeEncoderBenchmarkCall = defineIpc({
  channel: IpcChannel.CANCEL_NATIVE_ENCODER_BENCHMARK,
  args: z.tuple([z.uuid()]),
  result: z.undefined()
});

const registerCancelNativeEncoderBenchmark = ({ isShell }: TIpcContext) => {
  handleIpc(
    cancelNativeEncoderBenchmarkCall,
    async (id) => {
      const { cancelNativeEncoderBenchmark } =
        await import('../screen-share/native-capture');
      cancelNativeEncoderBenchmark(id);
      return undefined;
    },
    isShell
  );
};

export {
  cancelNativeEncoderBenchmarkCall,
  getNativeEncoderReportCall,
  registerCancelNativeEncoderBenchmark,
  registerGetNativeEncoderReport
};
