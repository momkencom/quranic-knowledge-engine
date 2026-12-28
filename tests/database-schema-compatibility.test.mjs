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
