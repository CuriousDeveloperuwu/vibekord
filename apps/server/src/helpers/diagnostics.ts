import { createDiagnosticEvent, type TDiagnosticLevel } from '@sharkord/shared';
import { randomUUID } from 'node:crypto';
import { logger } from '../logger';

const session = randomUUID();
let windowStart = 0;
let count = 0;
let warningCount = 0;

const recordServerDiagnostic = (
  level: TDiagnosticLevel,
  event: string,
  data?: unknown
) => {
  try {
    const now = Date.now();
    if (now < windowStart || now - windowStart >= 10000) {
      windowStart = now;
      count = 0;
      warningCount = 0;
    }
    // reserve a separate budget for warnings/errors during bursts.
    if (level === 'info' || level === 'debug') {
      if (++count > 2000) return;
    } else if (++warningCount > 300) return;
    const record = createDiagnosticEvent('server', level, event, data, now);
    // the record has its own level, and only diagnostics.log is meant to get it
    if (record)
      logger.debug('diagnostic %s', JSON.stringify({ ...record, session }));
  } catch {
    // diagnostics must not change media or HTTP lifecycle behavior
  }
};

const startServerResourceDiagnostics = () => {
  let previous = process.cpuUsage();
  let at = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    const next = process.cpuUsage();
    const memory = process.memoryUsage();
    const elapsed = now - at;
    const cpu = next.user + next.system - previous.user - previous.system;
    recordServerDiagnostic('info', 'resource sample', {
      rssMb: Math.round(memory.rss / 1024 / 1024),
      heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
      cpuPercent: elapsed > 0 ? Math.round(cpu / (elapsed * 10)) : undefined
    });
    previous = next;
    at = now;
  }, 60000);
  timer.unref();
};

export { recordServerDiagnostic, startServerResourceDiagnostics };
