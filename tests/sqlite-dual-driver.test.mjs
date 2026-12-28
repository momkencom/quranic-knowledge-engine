import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SqliteDatabase,
  createDatabase,
  resolveDatabaseDriver,
  resolveSqlitePath
} from '../packages/database/dist/index.js';

test('resolveDatabaseDriver defaults to sqlite in development and switches for postgres', () => {
  assert.equal(resolveDatabaseDriver({}), 'sqlite');
  assert.equal(resolveDatabaseDriver({ DATABASE_DRIVER: 'sqlite' }), 'sqlite');
  assert.equal(resolveDatabaseDriver({ DATABASE_DRIVER: 'postgres' }), 'postgres');
  assert.equal(resolveDatabaseDriver({ DATABASE_DRIVER: 'postgresql' }), 'postgres');
  assert.equal(resolveDatabaseDriver({ DATABASE_URL: 'postgres://user:pass@localhost:5432/qke' }), 'sqlite');
  assert.equal(
    resolveDatabaseDriver({ NODE_ENV: 'production', DATABASE_URL: 'postgres://user:pass@localhost:5432/qke' }),
    'sqlite'
  );
  assert.equal(
    resolveDatabaseDriver({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://user:pass@localhost:5432/qke' }),
    'sqlite'
  );
  assert.equal(
    resolveDatabaseDriver({
      NODE_ENV: 'production',
      DATABASE_DRIVER: 'postgres',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/qke'
    }),
    'postgres'
  );
  assert.equal(
    resolveDatabaseDriver({
      NODE_ENV: 'production',
      DATABASE_DRIVER: 'sqlite',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/qke'
    }),
    'sqlite'
  );
});

test('resolveSqlitePath honors explicit SQLITE_PATH and defaults to :memory: in test mode', () => {
  assert.equal(resolveSqlitePath({ SQLITE_PATH: '/tmp/custom.sqlite' }), '/tmp/custom.sqlite');
  assert.equal(resolveSqlitePath({ NODE_ENV: 'test' }), ':memory:');
});

test('SqliteDatabase executes parameterized queries, converts booleans/dates/JSON, and checks health', async () => {
  const db = createDatabase({ driver: 'sqlite', sqlitePath: ':memory:' });
  assert.equal(db.driver, 'sqlite');
  assert.equal(await db.health(), true);

  const sqliteDb = db instanceof SqliteDatabase ? db : null;
  assert.ok(sqliteDb);
  sqliteDb.exec(`
    CREATE TABLE datasets (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      commercial_use_allowed INTEGER NOT NULL DEFAULT 0,
      metadata TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  const now = new Date('2026-12-24T12:00:00.000Z');
  const inserted = await db.query(
    `INSERT INTO datasets (id, title, commercial_use_allowed, metadata, created_at)
     VALUES ($1, $2, $3::boolean, $4::jsonb, $5)`,
    ['ds-1', 'Candidate Corpus', false, { source: 'test' }, now]
  );
  assert.equal(inserted.rowCount, 1);

  const selected = await db.query('SELECT id, title, commercial_use_allowed, metadata, created_at FROM datasets WHERE id = $1', ['ds-1']);
  assert.equal(selected.rowCount, 1);
  assert.equal(selected.rows[0].title, 'Candidate Corpus');
  assert.equal(selected.rows[0].commercial_use_allowed, 0);
  assert.deepEqual(JSON.parse(selected.rows[0].metadata), { source: 'test' });
  assert.equal(selected.rows[0].created_at, '2026-12-24T12:00:00.000Z');

  await db.query('BEGIN IMMEDIATE');
  await db.query(
    'INSERT INTO datasets (id, title, commercial_use_allowed, metadata, created_at) VALUES ($1, $2, $3, $4, $5)',
    ['ds-2', 'Rolled back', true, {}, now]
  );
  await db.query('ROLLBACK');

  const count = await db.query('SELECT COUNT(*) AS total FROM datasets');
  assert.equal(Number(count.rows[0].total), 1);

  await db.close();
});

test('explicit PostgreSQL selection fails fast when DATABASE_URL is missing', () => {
  assert.throws(
    () => createDatabase({ driver: 'postgres' }, { DATABASE_DRIVER: 'postgres', NODE_ENV: 'production' }),
    /DATABASE_URL is required when PostgreSQL is selected/i
  );
});

test('independent SQLite adapters share one WAL database and enforce foreign keys', async (t) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-sqlite-shared-'));
  const databasePath = path.join(directory, 'shared.sqlite');
  const serviceA = new SqliteDatabase(databasePath);
  const serviceB = new SqliteDatabase(databasePath);

  t.after(async () => {
    await serviceA.close();
    await serviceB.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  serviceA.exec(`
    CREATE TABLE parents (id TEXT PRIMARY KEY);
    CREATE TABLE children (
      id TEXT PRIMARY KEY,
      parent_id TEXT NOT NULL REFERENCES parents(id) ON DELETE CASCADE
    );
    CREATE TABLE writes (id INTEGER PRIMARY KEY, service TEXT NOT NULL);
  `);

  await serviceA.query('INSERT INTO parents (id) VALUES ($1)', ['parent-1']);
  const sharedRead = await serviceB.query('SELECT id FROM parents WHERE id = $1', ['parent-1']);
  assert.equal(sharedRead.rows[0].id, 'parent-1');

  await assert.rejects(
    serviceB.query('INSERT INTO children (id, parent_id) VALUES ($1, $2)', ['orphan', 'missing-parent']),
    /FOREIGN KEY constraint failed/
  );

  await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      (index % 2 === 0 ? serviceA : serviceB).query(
        'INSERT INTO writes (id, service) VALUES ($1, $2)',
        [index, index % 2 === 0 ? 'web-api' : 'mcp']
      )
    )
  );

  const count = await serviceA.query('SELECT COUNT(*) AS total FROM writes');
  assert.equal(Number(count.rows[0].total), 20);
  const journal = await serviceB.query('PRAGMA journal_mode');
  assert.equal(String(journal.rows[0].journal_mode).toLowerCase(), 'wal');
});
