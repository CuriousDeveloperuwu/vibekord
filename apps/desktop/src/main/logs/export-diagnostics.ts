import { app, dialog, type BrowserWindow } from 'electron';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import * as yazl from 'yazl';
import { getDiagnosticReport, recordDesktopDiagnostic } from './diagnostics';

const systemInfo = () => ({
  appVersion: app.getVersion(),
  electron: process.versions.electron,
  chromium: process.versions.chrome,
  node: process.versions.node,
  platform: process.platform,
  arch: process.arch,
  osRelease: os.release(),
  logicalCpus: os.cpus().length,
  totalMemoryMb: Math.round(os.totalmem() / 1024 / 1024),
  gpuFeatures: app.getGPUFeatureStatus(),
  packaged: app.isPackaged
});

let exporting = false;
export const exportDiagnostics = async (
  window: BrowserWindow
): Promise<'saved' | 'cancelled' | 'failed'> => {
  if (exporting) return 'cancelled';
  exporting = true;
  let temporary: string | undefined;
  try {
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      defaultPath: `vibekord-diagnostics-${new Date().toISOString().slice(0, 10)}.zip`,
      filters: [{ name: 'ZIP', extensions: ['zip'] }]
    });
    if (canceled || !filePath) return 'cancelled';
    const report = getDiagnosticReport();
    const metadata = JSON.stringify(
      {
        schemaVersion: report.version,
        generatedAt: new Date().toISOString(),
        session: report.session,
        minimumLevel: report.level,
        ...systemInfo()
      },
      null,
      2
    );
    const records = report.records.map((record) => JSON.stringify(record));
    temporary = await mkdtemp(
      path.join(path.dirname(filePath), '.vibekord-diagnostics-')
    );
    const outputPath = path.join(temporary, 'report.zip');
    const zip = new yazl.ZipFile();
    const output = createWriteStream(outputPath, { flags: 'wx', mode: 0o600 });
    zip.on('error', (error) => output.destroy(error));
    const writing = pipeline(zip.outputStream, output);
    try {
      // no directory walking, arbitrary source files, or paths in the archive.
      zip.addBuffer(Buffer.from(metadata), 'system.json');
      zip.addBuffer(
        Buffer.from(records.join('\n') + '\n'),
        'diagnostics.jsonl'
      );
      zip.addBuffer(
        Buffer.from(
          'Local diagnostic events only. No raw application logs or server logs. ' +
            'Share this report only with someone you trust.\n'
        ),
        'README.txt'
      );
      zip.end();
    } catch (error) {
      output.destroy(error instanceof Error ? error : new Error('ZIP failed'));
    }
    await writing;
    await rename(outputPath, filePath);
    return 'saved';
  } catch {
    recordDesktopDiagnostic('warn', 'diagnostic export failed');
    return 'failed';
  } finally {
    if (temporary) {
      await rm(temporary, { recursive: true, force: true }).catch(
        () => undefined
      );
    }
    exporting = false;
  }
};
