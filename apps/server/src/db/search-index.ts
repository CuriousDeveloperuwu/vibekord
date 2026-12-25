import type { Database } from 'bun:sqlite';

// the index is derived data and lives outside the drizzle journal. upstream numbers and
// stamps its own migrations, and drizzle skips every entry older than the newest one
// applied, so a fork migration would silently hide the ones upstream adds later

// formatting can split a word in the stored html (hel<strong>lo</strong>). the sanitizer
// never lets these tags keep an attribute, so the bare tag is the only stored form.
// the message search strips the same list before it matches
const INLINE_TAGS = [
  '<strong>',
  '</strong>',
  '<em>',
  '</em>',
  '<code>',
  '</code>'
];

const stripInlineTags = (column: string) =>
  INLINE_TAGS.reduce(
    (expression, tag) => `replace(${expression}, '${tag}', '')`,
    column
  );

type TIndexedColumn = {
  index: string;
  table: string;
  column: string;
  toText: (column: string) => string;
};

const INDEXED_COLUMNS: TIndexedColumn[] = [
  {
    index: 'messages_search_index',
    table: 'messages',
    column: 'content',
    toText: stripInlineTags
  },
  {
    index: 'files_search_index',
    table: 'files',
    column: 'original_name',
    toText: (column) => column
  }
];

// created by the 0045_search_trigram migration of the 0.0.34 release candidates
const LEGACY_INDEXES = ['messages_search_trigram', 'files_search_trigram'];

const TRIGGER_EVENTS = ['insert', 'delete', 'update'];

const getStatements = ({ index, table, column, toText }: TIndexedColumn) => {
  const add = `INSERT INTO ${index}(rowid, ${column}) VALUES (new.id, ${toText(`new.${column}`)});`;
  const remove = `INSERT INTO ${index}(${index}, rowid, ${column}) VALUES ('delete', old.id, ${toText(`old.${column}`)});`;

  return new Map([
    // contentless, only rowids are read back and the text would be stored twice
    [
      index,
      `CREATE VIRTUAL TABLE ${index} USING fts5(${column}, content='', tokenize='trigram')`
    ],
    [
      `${index}_insert`,
      `CREATE TRIGGER ${index}_insert AFTER INSERT ON ${table} BEGIN ${add} END`
    ],
    [
      `${index}_delete`,
      `CREATE TRIGGER ${index}_delete AFTER DELETE ON ${table} BEGIN ${remove} END`
    ],
    [
      `${index}_update`,
      `CREATE TRIGGER ${index}_update AFTER UPDATE OF ${column} ON ${table} WHEN old.${column} IS NOT new.${column} BEGIN ${remove} ${add} END`
    ]
  ]);
};

const dropIndex = (sqlite: Database, index: string) => {
  for (const event of TRIGGER_EVENTS) {
    sqlite.run(`DROP TRIGGER IF EXISTS ${index}_${event}`);
  }

  sqlite.run(`DROP TABLE IF EXISTS ${index}`);
};

// runs after the migrations on every boot. a migration that rebuilds an indexed table takes
// the triggers with it, so anything missing or different means building the index again
const ensureSearchIndex = (sqlite: Database) => {
  const rows = sqlite.query('SELECT name, sql FROM sqlite_master').all() as {
    name: string;
    sql: string | null;
  }[];
  const existing = new Map(rows.map(({ name, sql }) => [name, sql]));

  sqlite.transaction(() => {
    for (const index of LEGACY_INDEXES) {
      if (existing.has(index)) dropIndex(sqlite, index);
    }

    for (const indexed of INDEXED_COLUMNS) {
      const { index, table, column, toText } = indexed;
      const statements = getStatements(indexed);
      const isCurrent = [...statements].every(
        ([name, statement]) => existing.get(name) === statement
      );

      if (isCurrent) continue;

      dropIndex(sqlite, index);

      for (const statement of statements.values()) {
        sqlite.run(statement);
      }

      sqlite.run(
        `INSERT INTO ${index}(rowid, ${column}) SELECT id, ${toText(column)} FROM ${table}`
      );
    }
  })();
};

export { ensureSearchIndex, INLINE_TAGS };
