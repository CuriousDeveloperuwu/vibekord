import {
  diagnosticLevelEnabled,
  maxDiagnosticMessageLength,
  parseDiagnosticEvent,
  type TDiagnosticEvent,
  type TDiagnosticLevel
} from '@sharkord/shared';
import {
  appendFileSync,
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync
} from 'node:fs';
import path from 'node:path';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const SESSION = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

type TJournalRecord = TDiagnosticEvent & { session: string };

// allow only a bounded number of events per window, independent of how fast
// a remote page can produce console messages.
export const createDiagnosticRateLimit = (limit: number, windowMs: number) => {
  let start = 0;
  let count = 0;
  return (now = Date.now()) => {
    if (now < start || now - start >= windowMs) {
      start = now;
      count = 0;
    }
    if (count >= limit) return false;
    count++;
    return true;
  };
};

export const createDiagnosticJournal = (
  directory: string,
  session: string,
  maxBytes = MAX_FILE_BYTES
) => {
  const active = path.join(directory, 'diagnostics.jsonl');
  const previous = path.join(directory, 'diagnostics.old.jsonl');
  let minimum: TDiagnosticLevel = 'info';
  let retryAt = 0;
  // even a burst of well-formed remote events cannot cause unbounded disk IO.
  const allow = createDiagnosticRateLimit(300, 10000);

  const record = (input: TDiagnosticEvent) => {
    if (!diagnosticLevelEnabled(input.level, minimum)) return;
    if (Date.now() < retryAt || !allow()) return;
    try {
      const event = parseDiagnosticEvent(input);
      if (!event) return;
      const line = JSON.stringify({ ...event, session }) + '\n';
      const size = Buffer.byteLength(line);
      if (size > maxDiagnosticMessageLength || size > maxBytes) return;
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const stat = lstatSync(active, { throwIfNoEntry: false });
      if (stat && !stat.isFile()) return;
      if (stat && stat.size + size > maxBytes) {
        rmSync(previous, { force: true });
        renameSync(active, previous);
      }
      appendFileSync(active, line, { mode: 0o600 });
    } catch {
      // a read-only/full disk cannot affect the call or flood another log.
      retryAt = Date.now() + 30000;
    }
  };

  const read = () => {
    const records: TJournalRecord[] = [];
    for (const file of [previous, active]) {
      let fd: number | undefined;
      try {
        const info = lstatSync(file, { throwIfNoEntry: false });
        if (!info?.isFile()) continue;
        fd = openSync(file, 'r');
        const stat = fstatSync(fd);
        if (!stat.isFile()) continue;
        const length = Math.min(maxBytes, stat.size);
        const offset = stat.size - length;
        const bytes = Buffer.alloc(length);
        const count = readSync(fd, bytes, 0, length, offset);
        const lines = bytes.toString('utf8', 0, count).split('\n');
        if (offset > 0) lines.shift();
        for (const line of lines) {
          if (!line || line.length > maxDiagnosticMessageLength) continue;
          try {
            const value = JSON.parse(line) as { session?: unknown };
            if (
              typeof value?.session !== 'string' ||
              !SESSION.test(value.session)
            )
              continue;
            const event = parseDiagnosticEvent(value);
            if (event) records.push({ ...event, session: value.session });
          } catch {
            // partial line from an interrupted write
          }
        }
      } catch {
        // the report remains useful when there are no logs yet.
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
    }
    return records;
  };

  return {
    record,
    read,
    setLevel: (level: TDiagnosticLevel) => {
      minimum = level;
    },
    getLevel: () => minimum
  };
};
