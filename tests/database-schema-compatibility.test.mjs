import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSchemaSnapshots, captureDatabaseSchema } from '../apps/mcp/dist/database-schema-compatibility.js';

function snapshot(driver, overrides = {}) {
  return {
    format: 'qke-schema-snapshot-v1', driver, capturedAt: '2026-12-28T00:00:00.000Z',
    schema: driver === 'postgres' ? 'public' : 'main',
    objects: [{
      name: 'documents', type: 'table',
      columns: [
        { name: 'id', type: driver === 'postgres' ? 'integer' : 'INTEGER', nullable: false, defaultValue: null, primaryKeyPosition: 1, generated: false, ordinalPosition: 1 },
        { name: 'title', type: 'text', nullable: false, defaultValue: null, primaryKeyPosition: 0, generated: false, ordinalPosition: 2 }
      ],
      indexes: [{ name: 'documents_title_idx', unique: false, columns: ['title'], definition: null }],
      foreignKeys: [], constraints: [], definition: null
    }],
    triggers: [], ...overrides
  };
}

test('schema comparison accepts equivalent PostgreSQL and SQLite table structures', () => {
  const report = compareSchemaSnapshots(snapshot('postgres'), snapshot('sqlite'));
  assert.equal(report.compatible, true);
  assert.equal(report.summary.blockingDifferences, 0);
});

test('schema comparison reports missing tables, columns, indexes, and foreign keys', () => {
  const base = snapshot('postgres').objects[0];
  const source = snapshot('postgres', { objects: [{
    ...base,
    columns: [...base.columns, { name: 'created_at', type: 'timestamp with time zone', nullable: false, defaultValue: 'now()', primaryKeyPosition: 0, generated: false, ordinalPosition: 3 }],
    indexes: [...base.indexes, { name: 'documents_title_unique', unique: true, columns: ['title'], definition: null }],
    foreignKeys: [{ columns: ['owner_id'], referencedTable: 'users', referencedColumns: ['id'], onUpdate: 'NO ACTION', onDelete: 'CASCADE' }]
  }, { name: 'archived_documents', type: 'table', columns: [], indexes: [], foreignKeys: [], constraints: [], definition: null }] });
  const report = compareSchemaSnapshots(source, snapshot('sqlite'));
  assert.equal(report.compatible, false);
  assert.deepEqual(report.differences.missingTablesInTarget, ['archived_documents']);
  assert.ok(report.differences.columns.some((item) => item.detail.includes('missing in target: created_at')));
  assert.equal(report.differences.indexes.length, 1);
  assert.equal(report.differences.foreignKeys.length, 1);
});

test('schema comparison treats type, nullability and primary-key drift as blocking', () => {
  const base = snapshot('sqlite').objects[0];
  const target = snapshot('sqlite', { objects: [{ ...base, columns: [
    { name: 'id', type: 'TEXT', nullable: true, defaultValue: null, primaryKeyPosition: 0, generated: false, ordinalPosition: 1 },
    { name: 'title', type: 'TEXT', nullable: true, defaultValue: null, primaryKeyPosition: 0, generated: false, ordinalPosition: 2 }
  ] }] });
  const report = compareSchemaSnapshots(snapshot('postgres'), target);
  assert.equal(report.compatible, false);
  assert.ok(report.differences.columns.length >= 3);
});

test('SQLite schema capture uses a transaction and always releases its client', async () => {
  const calls = [];
  const client = { async query(sql) { calls.push(sql); return { rows: [], rowCount: 0 }; }, release() { calls.push('RELEASE'); } };
  const db = { driver: 'sqlite', async connect() { return client; }, async query() { throw new Error('unexpected pool query'); }, async health() { return true; }, async withTransaction(fn) { return fn(client); } };
  const result = await captureDatabaseSchema(db);
  assert.equal(result.objects.length, 0);
  assert.equal(calls[0], 'BEGIN');
  assert.ok(calls.includes('COMMIT'));
  assert.equal(calls.at(-1), 'RELEASE');
});

test('PostgreSQL schema capture requests a repeatable-read read-only transaction', async () => {
  const calls = [];
  const client = { async query(sql) { calls.push(sql); return { rows: [], rowCount: 0 }; }, release() { calls.push('RELEASE'); } };
  const db = { driver: 'postgres', async connect() { return client; }, async query() { throw new Error('unexpected pool query'); }, async health() { return true; }, async withTransaction(fn) { return fn(client); } };
  const result = await captureDatabaseSchema(db);
  assert.equal(result.driver, 'postgres');
  assert.equal(calls[0], 'BEGIN');
  assert.match(calls[1], /REPEATABLE READ, READ ONLY/);
  assert.ok(calls.includes('COMMIT'));
  assert.equal(calls.at(-1), 'RELEASE');
});

test('SQLite schema capture normalizes primary keys and preserves unique indexes and foreign keys', async () => {
  const client = {
    async query(sql) {
      if (sql.includes('sqlite_master')) return { rows: [
        { name: 'docs', type: 'table', tbl_name: 'docs', sql: 'CREATE TABLE docs (id INTEGER PRIMARY KEY, title TEXT NOT NULL, CHECK (length(title) > 0))' },
        { name: 'docs_title_uq', type: 'index', tbl_name: 'docs', sql: 'CREATE UNIQUE INDEX docs_title_uq ON docs(title)' }
      ], rowCount: 2 };
      if (sql.includes('table_xinfo')) return { rows: [
        { cid: 0, name: 'id', type: 'INTEGER', notnull: 0, dflt_value: null, pk: 1, hidden: 0 },
        { cid: 1, name: 'title', type: 'TEXT', notnull: 1, dflt_value: null, pk: 0, hidden: 0 }
      ], rowCount: 2 };
      if (sql.includes('index_list')) return { rows: [
        { name: 'sqlite_autoindex_docs_1', unique: 1, origin: 'pk' },
        { name: 'docs_title_uq', unique: 1, origin: 'c' }
      ], rowCount: 2 };
      if (sql.includes('index_info')) return { rows: [{ name: 'title' }], rowCount: 1 };
      if (sql.includes('foreign_key_list')) return { rows: [
        { id: 0, seq: 0, table: 'users', from: 'owner_id', to: 'id', on_update: 'NO ACTION', on_delete: 'CASCADE' }
      ], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    release() {}
  };
  const db = { driver: 'sqlite', async connect() { return client; }, async query() { throw new Error('unexpected pool query'); }, async health() { return true; }, async withTransaction(fn) { return fn(client); } };
  const result = await captureDatabaseSchema(db);
  const docs = result.objects.find((item) => item.name === 'docs');
  assert.ok(docs);
  assert.equal(docs.columns[0].primaryKeyPosition, 1);
  assert.equal(docs.columns[0].nullable, false);
  assert.equal(docs.indexes.length, 1);
  assert.equal(docs.indexes[0].name, 'docs_title_uq');
  assert.equal(docs.foreignKeys[0].onDelete, 'CASCADE');
  assert.equal(docs.constraints.length, 1);
});
