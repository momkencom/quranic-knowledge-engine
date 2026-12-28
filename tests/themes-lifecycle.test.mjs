import test from 'node:test';
import assert from 'node:assert/strict';
import { createThemeDraft } from '../packages/shared/dist/theme-lifecycle.js';

function fakeDb({ parentExists = true } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.includes('SELECT id FROM qke_theme_nodes')) {
        return { rows: parentExists ? [{ id: values[0] }] : [], rowCount: parentExists ? 1 : 0 };
      }
      if (sql.includes('INSERT INTO qke_theme_nodes')) {
        return { rows: [{ id: 'theme-created' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }
  };
}

const input = {
  parentId: 'parent-id',
  slug: 'mercy',
  nodeKind: 'theme',
  definition: 'Quranic mercy',
  scopeNote: null,
  sortOrder: 10,
  labels: [
    { locale: 'ar', label: 'الرحمة', normalizedLabel: 'الرحمة', labelType: 'preferred' },
    { locale: 'en', label: 'Mercy', normalizedLabel: 'Mercy', labelType: 'alternate' }
  ]
};

test('shared theme draft workflow locks parent, writes node and all localized labels', async () => {
  const db = fakeDb();
  const result = await createThemeDraft(db, input, 'author-1');
  assert.deepEqual(result, { id: 'theme-created', status: 'draft' });
  assert.match(db.calls[0].sql, /FOR UPDATE/);
  assert.match(db.calls[1].sql, /INSERT INTO qke_theme_nodes/);
  assert.equal(db.calls[1].values[6], 'author-1');
  assert.equal(db.calls.filter(call => call.sql.includes('INSERT INTO qke_theme_labels')).length, 2);
});

test('shared theme draft workflow refuses a missing parent before inserting', async () => {
  const db = fakeDb({ parentExists: false });
  await assert.rejects(() => createThemeDraft(db, input, 'author-1'), /Parent theme not found/);
  assert.equal(db.calls.length, 1);
  assert.doesNotMatch(db.calls[0].sql, /INSERT/);
});
