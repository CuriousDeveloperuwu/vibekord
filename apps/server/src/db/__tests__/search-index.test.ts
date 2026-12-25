import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DRIZZLE_PATH } from '../../helpers/paths';
import { migrateDatabase } from '../migrate';
import { ensureSearchIndex } from '../search-index';

const LEGACY_AT = 1797808357981;
const LAST_SHARED_MIGRATION = 44;

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'search-index-'));

afterAll(() => fs.rmSync(workDir, { recursive: true, force: true }));

type TJournal = { entries: { idx: number; when: number; tag: string }[] };

const readJournal = (folder: string) =>
  JSON.parse(
    fs.readFileSync(path.join(folder, 'meta', '_journal.json'), 'utf-8')
  ) as TJournal;

const copyMigrations = (name: string, change: (journal: TJournal) => void) => {
  const folder = path.join(workDir, name);
  const journal = readJournal(DRIZZLE_PATH);

  fs.cpSync(DRIZZLE_PATH, folder, { recursive: true });
  change(journal);
  fs.writeFileSync(
    path.join(folder, 'meta', '_journal.json'),
    JSON.stringify(journal)
  );

  return folder;
};

// the database a 0.0.34 release candidate leaves behind
const createLegacyDatabase = async () => {
  const sqlite = new Database(':memory:', { strict: true });
  const db = drizzle({ client: sqlite });
  const shared = copyMigrations('shared', (journal) => {
    journal.entries = journal.entries.filter(
      ({ idx }) => idx <= LAST_SHARED_MIGRATION
    );
  });

  await migrateDatabase(sqlite, db, shared);

  sqlite.run(
    "CREATE VIRTUAL TABLE messages_search_trigram USING fts5(content, content='messages', content_rowid='id', tokenize='trigram')"
  );
  sqlite.run(
    'CREATE TRIGGER messages_search_trigram_insert AFTER INSERT ON messages BEGIN INSERT INTO messages_search_trigram(rowid, content) VALUES (new.id, new.content); END'
  );
  sqlite.run(
    'INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)',
    ['legacy', LEGACY_AT]
  );

  return { sqlite, db };
};

const getNames = (sqlite: Database) =>
  (
    sqlite.query('SELECT name FROM sqlite_master').all() as { name: string }[]
  ).map(({ name }) => name);

const getApplied = (sqlite: Database) =>
  (
    sqlite
      .query('SELECT created_at FROM __drizzle_migrations ORDER BY created_at')
      .all() as { created_at: number }[]
  ).map(({ created_at }) => created_at);

const find = (sqlite: Database, text: string) =>
  (
    sqlite
      .query(
        'SELECT rowid AS id FROM messages_search_index WHERE messages_search_index MATCH ?'
      )
      .all(`"${text}"`) as { id: number }[]
  ).map(({ id }) => id);

describe('search index', () => {
  test('should apply the upstream migrations a release candidate would hide', async () => {
    const { sqlite, db } = await createLegacyDatabase();

    await migrateDatabase(sqlite, db, DRIZZLE_PATH);

    const names = getNames(sqlite);

    expect(getApplied(sqlite)).toEqual(
      readJournal(DRIZZLE_PATH).entries.map(({ when }) => when)
    );
    expect(names).toContain('password_recovery_codes');
    expect(names).toContain('messages_search_index');
    expect(names.some((name) => name.includes('search_trigram'))).toBe(false);
  });

  test('should keep the release candidate bootable when a migration fails', async () => {
    const { sqlite, db } = await createLegacyDatabase();
    const broken = copyMigrations('broken', (journal) => {
      fs.writeFileSync(
        path.join(workDir, 'broken', `${journal.entries.at(-1)!.tag}.sql`),
        'SELECT * FROM missing_table;'
      );
    });

    const before = getApplied(sqlite);

    await expect(migrateDatabase(sqlite, db, broken)).rejects.toThrow();

    expect(getApplied(sqlite)).toEqual(before);
    expect(getNames(sqlite)).toContain('messages_search_trigram');
  });

  test('should follow writes and rebuild once a trigger is gone', () => {
    const sqlite = new Database(':memory:', { strict: true });

    sqlite.run('CREATE TABLE messages (id INTEGER PRIMARY KEY, content TEXT)');
    sqlite.run(
      'CREATE TABLE files (id INTEGER PRIMARY KEY, original_name TEXT)'
    );
    sqlite.run(
      "INSERT INTO messages VALUES (1, 'hel<strong>lo</strong>'), (2, NULL)"
    );

    ensureSearchIndex(sqlite);
    expect(find(sqlite, 'hello')).toEqual([1]);

    sqlite.run("INSERT INTO messages VALUES (3, 'say hello')");
    sqlite.run("UPDATE messages SET content = 'goodbye' WHERE id = 1");
    sqlite.run("UPDATE messages SET content = 'hello' WHERE id = 2");
    expect(find(sqlite, 'hello')).toEqual([2, 3]);
    expect(find(sqlite, 'goodbye')).toEqual([1]);

    sqlite.run('DELETE FROM messages WHERE id = 3');
    expect(find(sqlite, 'hello')).toEqual([2]);

    sqlite.run('DROP TRIGGER messages_search_index_insert');
    sqlite.run("INSERT INTO messages VALUES (4, 'hello again')");
    expect(find(sqlite, 'hello')).toEqual([2]);

    ensureSearchIndex(sqlite);
    expect(find(sqlite, 'hello')).toEqual([2, 4]);
  });
});
