import { z } from 'zod';
import { IpcChannel } from '../../shared/constants';
import { defineIpc } from './define-ipc';
import { handleIpc } from './handle-ipc';
import type { TIpcContext } from './types';

const exportDiagnosticsCall = defineIpc({
  channel: IpcChannel.EXPORT_DIAGNOSTICS,
  args: z.tuple([]),
  result: z.enum(['saved', 'cancelled', 'failed'])
});

const registerExportDiagnostics = ({
  exportDiagnostics,
  isShell
}: TIpcContext) => {
  handleIpc(exportDiagnosticsCall, exportDiagnostics, isShell);
};

export { exportDiagnosticsCall, registerExportDiagnostics };
