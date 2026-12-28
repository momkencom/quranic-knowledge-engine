import test from 'node:test';
import assert from 'node:assert/strict';
import { submitTheme, approveTheme, retireTheme } from '../packages/shared/dist/theme-lifecycle.js';

function lifecycleDb({ theme = { id: 'theme-1', parent_id: null, created_by: 'author-1', status: 'draft' }, label = true, parentStatus = 'published' } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.includes('SELECT id,status FROM qke_theme_nodes')) return { rows: theme ? [{ id: theme.id, status: theme.status }] : [] };
      if (sql.includes('SELECT id,parent_id,created_by,status')) return { rows: theme ? [theme] : [] };
      if (sql.includes('SELECT id FROM qke_theme_labels')) return { rows: label ? [{ id: 'label-1' }] : [] };
      if (sql.includes('SELECT status FROM qke_theme_nodes')) return { rows: parentStatus ? [{ status: parentStatus }] : [] };
      if (sql.includes('UPDATE qke_theme_nodes')) return { rows: [{ id: values[0], status: sql.includes("'published'") ? 'published' : sql.includes("'retired'") ? 'retired' : 'under_review' }] };
      return { rows: [] };
    }
  };
}

test('submitTheme requires an Arabic preferred label and locks the draft', async () => {
  const db = lifecycleDb();
  const result = await submitTheme(db, 'theme-1', 'author-1');
  assert.deepEqual(result, { id: 'theme-1', status: 'under_review' });
  assert.match(db.calls[0].sql, /FOR UPDATE/);
  assert.match(db.calls[2].sql, /UPDATE qke_theme_nodes/);

  const missingLabel = lifecycleDb({ label: false });
  await assert.rejects(() => submitTheme(missingLabel, 'theme-1', 'author-1'), /preferred Arabic label/);
  assert.equal(missingLabel.calls.length, 2);
});

test('approveTheme rejects self-review and requires a published parent', async () => {
  const selfReview = lifecycleDb({ theme: { id: 'theme-1', parent_id: null, created_by: 'reviewer-1', status: 'under_review' } });
  await assert.rejects(() => approveTheme(selfReview, 'theme-1', 'reviewer-1'), /author cannot approve/);
  assert.equal(selfReview.calls.length, 1);

  const unpublishedParent = lifecycleDb({
    theme: { id: 'theme-1', parent_id: 'parent-1', created_by: 'author-1', status: 'under_review' },
    parentStatus: 'draft'
  });
  await assert.rejects(() => approveTheme(unpublishedParent, 'theme-1', 'reviewer-1'), /Parent theme must be published/);
  assert.equal(unpublishedParent.calls.length, 2);
});

test('approveTheme publishes only an independently reviewed child of a published parent', async () => {
  const db = lifecycleDb({
    theme: { id: 'theme-1', parent_id: 'parent-1', created_by: 'author-1', status: 'under_review' }
  });
  const result = await approveTheme(db, 'theme-1', 'reviewer-1');
  assert.deepEqual(result, { id: 'theme-1', status: 'published' });
  assert.match(db.calls[0].sql, /FOR UPDATE/);
  assert.match(db.calls[1].sql, /FOR SHARE/);
});

test('retireTheme locks and retires a non-retired theme with no active dependants', async () => {
  const calls=[];
  const db={async query(sql,values=[]){calls.push({sql,values});
    if(sql.includes('SELECT id,status FROM qke_theme_nodes')) return {rows:[{id:'theme-1',status:'published'}]};
    if(sql.includes('WITH RECURSIVE tree')) return {rows:[{count:'0'}]};
    if(sql.includes('FROM qke_theme_assignments a')) return {rows:[{count:'0'}]};
    if(sql.includes('FROM qke_theme_relations r')) return {rows:[{count:'0'}]};
    if(sql.includes("SET status='retired'")) return {rows:[{id:'theme-1',status:'retired'}]};
    return {rows:[]};
  }};
  const result=await retireTheme(db,'theme-1','admin-1');
  assert.deepEqual(result,{id:'theme-1',status:'retired'});
  assert.match(calls[0].sql,/FOR UPDATE/);
  assert.ok(calls.some(x=>x.sql.includes("SET status='retired'")&&x.sql.includes('updated_by')));
});
