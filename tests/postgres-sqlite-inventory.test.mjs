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
