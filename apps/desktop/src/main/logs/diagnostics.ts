import {
  createDiagnosticEvent,
  type TDiagnosticEvent,
  type TDiagnosticLevel
} from '@sharkord/shared';
import { app } from 'electron';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { createDiagnosticJournal } from './diagnostic-journal';

const session = randomUUID();
let journal: ReturnType<typeof createDiagnosticJournal> | undefined;
const getJournal = () => {
  journal ??= createDiagnosticJournal(
    path.join(app.getPath('userData'), 'logs'),
    session
  );
  return journal;
};

export const recordDiagnostic = (event: TDiagnosticEvent) => {
  try {
    const target = getJournal();
    target.record(event);
  } catch {
    // logging must be best-effort, even before Electron is ready
  }
};

export const recordDesktopDiagnostic = (
  level: TDiagnosticLevel,
  event: string,
  data?: unknown
) => {
  const record = createDiagnosticEvent('desktop', level, event, data);
  if (record) recordDiagnostic(record);
};

export const recordObsDiagnostic = (
  level: TDiagnosticLevel,
  event: unknown,
  data?: unknown,
  captureId?: string
) => {
  try {
    if (typeof event !== 'string') return;
    const details = data && typeof data === 'object' ? data : {};
    const record = createDiagnosticEvent('obs', level, event, {
      ...details,
      captureId
    });
    if (record) recordDiagnostic(record);
  } catch {
    // do not let an invalid diagnostic payload interrupt OBS
  }
};

export const setDiagnosticJournalLevel = (level: TDiagnosticLevel) => {
  try {
    const target = getJournal();
    if (level !== target.getLevel()) {
      target.setLevel(level);
      recordDesktopDiagnostic('info', 'diagnostic level changed', { level });
    }
  } catch {
    // diagnostics must not interfere with settings persistence
  }
};

export const getDiagnosticReport = () => {
  const target = getJournal();
  return {
    version: 1,
    session,
    level: target.getLevel(),
    records: target.read()
  };
};
