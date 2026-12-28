import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMigrationDriver } from '../scripts/run-migrations.mjs';

test('PostgreSQL migrations require an explicit PostgreSQL driver', () => {
  assert.equal(resolveMigrationDriver({}), 'sqlite');
  assert.equal(resolveMigrationDriver({ DATABASE_URL: 'postgres://user:pass@localhost:5432/qke' }), 'sqlite');
  assert.equal(resolveMigrationDriver({ DATABASE_DRIVER: 'sqlite', DATABASE_URL: 'postgres://user:pass@localhost:5432/qke' }), 'sqlite');
  assert.equal(resolveMigrationDriver({ DATABASE_DRIVER: 'postgres' }), 'postgres');
  assert.equal(resolveMigrationDriver({ DATABASE_DRIVER: 'postgresql' }), 'postgres');
  assert.equal(resolveMigrationDriver({ DATABASE_DRIVER: 'POSTGRES' }), 'postgres');
});
