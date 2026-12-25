import { sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { db } from '..';

const INDEX_CANDIDATE_LIMIT = 512;

// narrows a GLOB search to the rows sharing its trigrams, the GLOB stays authoritative.
// only for queries where every match is guaranteed to hold the same ASCII trigrams.
// broad matches are cheaper in date order with an early LIMIT than materializing every
// matching rowid, so those get no candidates and the check itself is bounded
const indexedCandidates = (
  id: SQLiteColumn,
  index: 'messages_search_index' | 'files_search_index',
  query: string
): SQL | undefined => {
  if (!/^[a-z0-9]{3,}$/.test(query)) return undefined;

  const table = sql.raw(index);
  const phrase = `"${query}"`;
  const { count } = db.get<{ count: number }>(
    sql`SELECT count(*) AS count FROM (SELECT rowid FROM ${table} WHERE ${table} MATCH ${phrase} LIMIT ${INDEX_CANDIDATE_LIMIT})`
  );

  if (count >= INDEX_CANDIDATE_LIMIT) return undefined;

  return sql`${id} IN (SELECT rowid FROM ${table} WHERE ${table} MATCH ${phrase})`;
};

export { indexedCandidates };
