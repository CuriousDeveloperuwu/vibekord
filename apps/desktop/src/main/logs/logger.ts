import type { TDiagnosticLevel } from '@sharkord/shared';
import { app } from 'electron';
import log from 'electron-log/main';
import os from 'os';
import path from 'path';
import {
  recordDesktopDiagnostic,
  recordObsDiagnostic,
  setDiagnosticJournalLevel
} from './diagnostics';

// a long session still holds its start, older lines rotate into main.old.log
const MAX_LOG_SIZE = 5 * 1024 * 1024;

// inside the app folder on every platform, macos would otherwise put it in ~/Library/Logs
const getLogsFolder = () => path.join(app.getPath('userData'), 'logs');

const createLogger = (scope: string) => log.scope(scope);

const obsLog = log.create({ logId: 'obs' });
obsLog.transports.file.resolvePathFn = () =>
  path.join(getLogsFolder(), 'obs.log');
obsLog.transports.file.maxSize = MAX_LOG_SIZE;
obsLog.transports.console.level = false;
obsLog.transports.ipc.level = false;

const createObsLogger = (scope: string, captureId?: string) => {
  const original = obsLog.scope(scope);
  const write = (level: TDiagnosticLevel, args: unknown[]) => {
    original[level](...args);
    recordObsDiagnostic(level, args[0], args[1], captureId);
  };
  return {
    ...original,
    debug: (...args: unknown[]) => write('debug', args),
    info: (...args: unknown[]) => write('info', args),
    warn: (...args: unknown[]) => write('warn', args),
    error: (...args: unknown[]) => write('error', args)
  };
};

const setDiagnosticLogLevel = (level: TDiagnosticLevel) => {
  log.transports.file.level = level;
  obsLog.transports.file.level = level;
  setDiagnosticJournalLevel(level);
};

const logEnvironment = () => {
  const logger = createLogger('app');

  logger.info('starting', {
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    platform: process.platform,
    arch: process.arch,
    os: os.release(),
    packaged: app.isPackaged,
    sessionType: process.env.XDG_SESSION_TYPE,
    desktop: process.env.XDG_CURRENT_DESKTOP
  });
};

const initLogger = () => {
  log.transports.file.resolvePathFn = () =>
    path.join(getLogsFolder(), 'main.log');
  log.transports.file.maxSize = MAX_LOG_SIZE;

  log.errorHandler.startCatching();

  // not electron-log's event logger, it writes the page address of every event into the file
  const logger = createLogger('app');

  app.on('child-process-gone', (_event, { type, name, reason, exitCode }) => {
    logger.error('child process gone', { type, name, reason, exitCode });
    recordDesktopDiagnostic('error', 'child process gone', {
      type,
      reason,
      exitCode
    });
  });

  app.on('certificate-error', (_event, _contents, _url, error) => {
    logger.warn('certificate error', { error });
    recordDesktopDiagnostic('warn', 'certificate error');
  });

  recordDesktopDiagnostic('info', 'starting', { packaged: app.isPackaged });
  logEnvironment();

  // aggregate only process counts and resource totals, never command lines or names.
  const timer = setInterval(() => {
    try {
      const metrics = app.getAppMetrics();
      let memoryKb = 0;
      let cpuPercent = 0;
      for (const metric of metrics) {
        memoryKb += metric.memory?.workingSetSize ?? 0;
        cpuPercent += metric.cpu?.percentCPUUsage ?? 0;
      }
      recordDesktopDiagnostic('info', 'resource sample', {
        processCount: metrics.length,
        memoryMb: Math.round(memoryKb / 1024),
        cpuPercent: Math.round(cpuPercent)
      });
    } catch {
      // resource measurement is optional
    }
  }, 60000);
  timer.unref();
  app.once('will-quit', () => clearInterval(timer));
};

export {
  createLogger,
  createObsLogger,
  getLogsFolder,
  initLogger,
  setDiagnosticLogLevel
};
