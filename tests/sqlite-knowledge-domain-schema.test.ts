import test from 'node:test';
import assert from 'node:assert/strict';
import { SqliteDatabase } from '../packages/database/src/index.ts';
import { ensureSqliteThemesSchema } from '../apps/api/src/themes/themes.sqlite-schema.ts';
import { getDb } from '../apps/web/src/lib/qke-db.ts';
import { ensureMcpSqliteKnowledgeSchema } from '../apps/mcp/src/db.ts';

const requiredTables = [
  'topics',
  'entity_types',
  'entities',
  'chronology_schemes',
  'chronology_claims',
  'reports',
  'report_verse_links'
];

async function assertTables(query: (sql: string) => Promise<{ rows: Array<{ name: string }> }>) {
  const result = await query(
    `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${requiredTables.map(x => `'${x}'`).join(',')})`
  );
  assert.deepEqual(new Set(result.rows.map(row => row.name)), new Set(requiredTables));
}

test('web SQLite schema provisions the knowledge-domain read tables', async () => {
  const previousDriver = process.env.DATABASE_DRIVER;
  const previousPath = process.env.SQLITE_PATH;
  process.env.DATABASE_DRIVER = 'sqlite';
  process.env.SQLITE_PATH = ':memory:';
  try {
    const db = getDb();
    await assertTables(sql => db.query<{name:string}>(sql));
  } finally {
    if (previousDriver === undefined) delete process.env.DATABASE_DRIVER;
    else process.env.DATABASE_DRIVER = previousDriver;
    if (previousPath === undefined) delete process.env.SQLITE_PATH;
    else process.env.SQLITE_PATH = previousPath;
  }
});

test('API SQLite theme lifecycle schema provisions the same knowledge-domain tables', async () => {
  const db = new SqliteDatabase(':memory:');
  try {
    await ensureSqliteThemesSchema(db);
    await assertTables(sql => db.query<{name:string}>(sql));
  } finally {
    await db.close();
  }
});


test('standalone MCP SQLite schema provisions the knowledge-domain read tables', async () => {
  const db = new SqliteDatabase(':memory:');
  try {
    ensureMcpSqliteKnowledgeSchema({ exec: sql => db.exec(sql) });
    await assertTables(sql => db.query<{name:string}>(sql));
  } finally {
    await db.close();
  }
});
