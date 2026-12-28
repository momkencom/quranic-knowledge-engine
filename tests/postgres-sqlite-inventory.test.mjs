import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseInventoryOptions,
  quoteIdentifier
} from '../scripts/inventory-postgres-for-sqlite.mjs';

test('quoteIdentifier safely quotes PostgreSQL identifiers', () => {
  assert.equal(quoteIdentifier('public'), '"public"');
  assert.equal(quoteIdentifier('odd"name'), '"odd""name"');
  assert.throws(() => quoteIdentifier(''), /identifier is required/);
  assert.throws(() => quoteIdentifier('bad\0name'), /identifier is required/);
});

test('parseInventoryOptions defaults to catalog estimates', () => {
  assert.deepEqual(parseInventoryOptions([]), { exactCounts: false });
});

test('parseInventoryOptions enables explicit exact counts', () => {
  assert.deepEqual(parseInventoryOptions(['--exact-counts']), { exactCounts: true });
});

test('parseInventoryOptions rejects unknown flags', () => {
  assert.throws(() => parseInventoryOptions(['--dump-data']), /Unknown option/);
});


test('collectPostgresInventory reports PostgreSQL-only objects needed for migration planning', async () => {
  const { collectPostgresInventory } = await import('../scripts/inventory-postgres-for-sqlite.mjs');
  const client = {
    async query(sql) {
      if (sql === 'BEGIN READ ONLY' || sql === 'COMMIT') return { rows: [] };
      if (sql.includes("current_setting('server_version')")) return { rows: [{ server_version: '17', database_name: 'qke', current_schema: 'public', database_size_bytes: '1024' }] };
      if (sql.includes('FROM pg_class c')) return { rows: [] };
      if (sql.includes('information_schema.tables')) return { rows: [{ present: false }] };
      if (sql.includes('FROM pg_sequences')) return { rows: [{ schema_name: 'public', sequence_name: 'users_id_seq', data_type: 'bigint' }] };
      if (sql.includes('FROM pg_views')) return { rows: [{ schema_name: 'public', view_name: 'active_users' }] };
      if (sql.includes('FROM pg_matviews')) return { rows: [{ schema_name: 'public', view_name: 'daily_stats' }] };
      if (sql.includes('FROM information_schema.triggers')) return { rows: [{ schema_name: 'public', trigger_name: 'audit_user' }] };
      if (sql.includes('FROM pg_proc')) return { rows: [{ schema_name: 'public', routine_name: 'normalize_arabic' }] };
      if (sql.includes('FROM pg_type')) return { rows: [{ schema_name: 'public', type_name: 'review_status' }] };
      if (sql.includes('FROM pg_extension')) return { rows: [{ extension_name: 'pgcrypto' }] };
      if (sql.includes('FROM pg_policies')) return { rows: [{ schema_name: 'public', table_name: 'qke_users', policy_name: 'user_read' }] };
      throw new Error(`Unexpected query: ${sql}`);
    }
  };

  const result = await collectPostgresInventory(client);
  assert.equal(result.sequences[0].sequence_name, 'users_id_seq');
  assert.equal(result.views[0].view_name, 'active_users');
  assert.equal(result.materialized_views[0].view_name, 'daily_stats');
  assert.equal(result.triggers[0].trigger_name, 'audit_user');
  assert.equal(result.routines[0].routine_name, 'normalize_arabic');
  assert.equal(result.enum_types[0].type_name, 'review_status');
  assert.equal(result.extensions[0].extension_name, 'pgcrypto');
  assert.equal(result.row_level_security_policies[0].policy_name, 'user_read');
});
