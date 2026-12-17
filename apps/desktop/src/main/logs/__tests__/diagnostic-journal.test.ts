import { createDiagnosticEvent } from '@sharkord/shared';
import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  createDiagnosticJournal,
  createDiagnosticRateLimit
} from '../diagnostic-journal';

const session = '9be60db2-9712-4055-8e90-3f4e0ea44107';

test('rotates a bounded two-file journal and sanitizes records again when read', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vibekord-journal-'));
  try {
    const max = 800;
    const journal = createDiagnosticJournal(dir, session, max);
    assert.deepEqual(journal.read(), []);
    const event = createDiagnosticEvent('desktop', 'info', 'resource sample', {
      cpuPercent: 12
    })!;
    for (let i = 0; i < 40; i++) journal.record({ ...event, at: i });
    const files = readdirSync(dir).sort();
    assert.deepEqual(files, ['diagnostics.jsonl', 'diagnostics.old.jsonl']);
    for (const file of files)
      assert.ok(statSync(path.join(dir, file)).size <= max);
    const records = journal.read();
    assert.ok(records.length < 40);
    assert.equal(records.at(-1)?.at, 39);
    assert.ok(records.every((entry) => entry.session === session));
    journal.setLevel('warn');
    journal.record({ ...event, at: 100 });
    assert.equal(journal.read().at(-1)?.at, 39);
    journal.record({
      ...event,
      level: 'error',
      at: 101,
      data: { token: 'private' }
    });
    assert.deepEqual(journal.read().at(-1)?.data, {});
    assert.equal(
      readFileSync(path.join(dir, 'diagnostics.jsonl'), 'utf8').includes(
        'private'
      ),
      false
    );
    appendFileSync(
      path.join(dir, 'diagnostics.jsonl'),
      JSON.stringify({
        ...event,
        at: 102,
        session,
        data: { token: 'private', fps: 60 }
      }) + '\n{partial'
    );
    assert.deepEqual(journal.read().at(-1)?.data, { fps: 60 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rate limit resets on the next window and on a clock rollback', () => {
  const allowed = createDiagnosticRateLimit(2, 100);
  assert.equal(allowed(1000), true);
  assert.equal(allowed(1001), true);
  assert.equal(allowed(1099), false);
  assert.equal(allowed(1100), true);
  assert.equal(allowed(900), true);
});
