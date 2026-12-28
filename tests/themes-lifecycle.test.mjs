import test from 'node:test';
import assert from 'node:assert/strict';
import { createThemeDraft, assertNoOverlappingThemeAssignment } from '../packages/shared/dist/theme-lifecycle.js';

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

test('assignment guard serializes concurrent writes and rejects verse-level duplicates', async () => {
  const calls = [];
  const db = { async query(sql, values = []) {
    calls.push({ sql, values });
    if (sql.includes('SELECT a.span_start_word')) return { rows: [{ span_start_word: null, span_end_word: null }] };
    return { rows: [] };
  }};
  await assert.rejects(() => assertNoOverlappingThemeAssignment(db, {
    themeId:'theme-1',verseId:'verse-1',spanStartWord:2,spanEndWord:4
  }), /already covers this verse or an overlapping word span/);
  assert.match(calls[0].sql,/pg_advisory_xact_lock/);
  assert.match(calls[1].sql,/FOR UPDATE OF a/);
});

test('assignment guard rejects intersecting spans but permits disjoint spans', async () => {
  const db = { async query(sql) {
    if (sql.includes('SELECT a.span_start_word')) return { rows: [{span_start_word:3,span_end_word:5}] };
    return { rows: [] };
  }};
  await assert.rejects(() => assertNoOverlappingThemeAssignment(db, {
    themeId:'theme-1',verseId:'verse-1',spanStartWord:5,spanEndWord:7
  }), /overlapping word span/);
  await assert.doesNotReject(() => assertNoOverlappingThemeAssignment(db, {
    themeId:'theme-1',verseId:'verse-1',spanStartWord:6,spanEndWord:8
  }));
});


test('shared assignment submission locks claim, transitions status and records event', async () => {
  const calls=[];
  const db={async query(sql,values=[]){calls.push({sql,values});
    if(sql.includes('SELECT a.claim_id,c.review_status')) return {rows:[{claim_id:'claim-1',review_status:'draft'}]};
    if(sql.includes("UPDATE knowledge_claims SET review_status='under_review'")) return {rows:[{id:'claim-1'}]};
    return {rows:[]};
  }};
  const {submitThemeAssignment}=await import('../packages/shared/dist/theme-lifecycle.js');
  assert.deepEqual(await submitThemeAssignment(db,'assignment-1','reviewer-1'),{assignmentId:'assignment-1',reviewStatus:'under_review'});
  assert.match(calls[0].sql,/FOR UPDATE OF a,c/);
  assert.ok(calls.some(x=>x.sql.includes("event_type,note")||x.sql.includes("VALUES($1,'submitted'")));
});

test('shared assignment approval enforces independent reviewer, published theme and supporting evidence', async () => {
  const calls=[];
  const db={async query(sql,values=[]){calls.push({sql,values});
    if(sql.includes('SELECT a.claim_id,a.created_by,a.theme_id,c.review_status')) return {rows:[{claim_id:'claim-1',created_by:'author-1',theme_id:'theme-1',review_status:'under_review'}]};
    if(sql.includes('SELECT status FROM qke_theme_nodes')) return {rows:[{status:'published'}]};
    if(sql.includes('SELECT count(*)::text AS count FROM claim_sources')) return {rows:[{count:'1'}]};
    if(sql.includes("UPDATE knowledge_claims SET review_status='approved'")) return {rows:[{id:'claim-1'}]};
    return {rows:[]};
  }};
  const {approveThemeAssignment}=await import('../packages/shared/dist/theme-lifecycle.js');
  assert.deepEqual(await approveThemeAssignment(db,'assignment-1','reviewer-1','Reviewer'),{assignmentId:'assignment-1',reviewStatus:'approved'});
  assert.ok(calls.some(x=>x.sql.includes("decision,rationale")&&x.sql.includes("'approve'")));
  await assert.rejects(()=>approveThemeAssignment(db,'assignment-1','author-1','Author'),/cannot approve their own annotation/);
});

test('shared assignment rejection requires rationale and records review decision', async () => {
  const calls=[];
  const db={async query(sql,values=[]){calls.push({sql,values});
    if(sql.includes('SELECT a.claim_id,a.created_by,c.review_status')) return {rows:[{claim_id:'claim-1',created_by:'author-1',review_status:'under_review'}]};
    if(sql.includes("UPDATE knowledge_claims SET review_status='rejected'")) return {rows:[{id:'claim-1'}]};
    return {rows:[]};
  }};
  const {rejectThemeAssignment}=await import('../packages/shared/dist/theme-lifecycle.js');
  await assert.rejects(()=>rejectThemeAssignment(db,'assignment-1','reviewer-1','Reviewer',' '),/rationale is required/);
  assert.deepEqual(await rejectThemeAssignment(db,'assignment-1','reviewer-1','Reviewer','Insufficient evidence.'),{assignmentId:'assignment-1',reviewStatus:'rejected'});
  assert.ok(calls.some(x=>x.sql.includes("'reject'")&&x.values.includes('Insufficient evidence.')));
});

test('shared assignment creation persists claim, sources, assignment and audit event', async () => {
  const calls=[];
  const db={async query(sql,values=[]){calls.push({sql,values});
    if(sql.includes('SELECT id FROM quran_verses')) return {rows:[{id:'verse-1'}]};
    if(sql.includes('SELECT id FROM qke_theme_nodes')) return {rows:[{id:'theme-1'}]};
    if(sql.includes('SELECT a.span_start_word')) return {rows:[]};
    if(sql.includes('SELECT max(w.position)')) return {rows:[{count:'7'}]};
    if(sql.includes('INSERT INTO knowledge_claims')) return {rows:[{id:'claim-1'}]};
    if(sql.includes('INSERT INTO qke_theme_assignments')) return {rows:[{id:'assignment-1'}]};
    return {rows:[]};
  }};
  const {createThemeAssignment}=await import('../packages/shared/dist/theme-lifecycle.js');
  const input={
    themeId:'theme-1',surahNumber:2,ayahNumber:3,spanStartWord:2,spanEndWord:4,
    assertionKind:'explicit',evidenceNote:'Clear textual evidence.',
    annotationMethod:'human',confidence:0.95,
    sources:[{sourceReferenceId:'source-1',supportType:'supports',note:'Primary source'}]
  };
  assert.deepEqual(await createThemeAssignment(db,input,'author-1'),{
    assignmentId:'assignment-1',claimId:'claim-1',reviewStatus:'draft'
  });
  assert.ok(calls.some(x=>x.sql.includes('pg_advisory_xact_lock')));
  assert.ok(calls.some(x=>x.sql.includes('INSERT INTO claim_sources')));
  assert.ok(calls.some(x=>x.sql.includes('INSERT INTO qke_theme_assignment_events')));
  assert.equal(calls.find(x=>x.sql.includes('INSERT INTO qke_theme_assignments')).values[9],'author-1');
});

test('shared assignment creation rejects spans beyond canonical word occurrences', async () => {
  const db={async query(sql){
    if(sql.includes('SELECT id FROM quran_verses')) return {rows:[{id:'verse-1'}]};
    if(sql.includes('SELECT id FROM qke_theme_nodes')) return {rows:[{id:'theme-1'}]};
    if(sql.includes('SELECT a.span_start_word')) return {rows:[]};
    if(sql.includes('SELECT max(w.position)')) return {rows:[{count:'3'}]};
    return {rows:[]};
  }};
  const {createThemeAssignment}=await import('../packages/shared/dist/theme-lifecycle.js');
  await assert.rejects(()=>createThemeAssignment(db,{
    themeId:'theme-1',surahNumber:2,ayahNumber:3,spanStartWord:2,spanEndWord:4,
    assertionKind:'explicit',evidenceNote:'Evidence',annotationMethod:'human',
    confidence:null,sources:[]
  },'author-1'),/exceeds the canonical word-occurrence range/);
});
