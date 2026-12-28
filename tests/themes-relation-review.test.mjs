import test from 'node:test';
import assert from 'node:assert/strict';
import { submitThemeRelation, approveThemeRelation, rejectThemeRelation } from '../packages/shared/dist/theme-lifecycle.js';

function relationDb(status='under_review') {
  const calls=[];
  return {calls,async query(sql,values=[]){
    calls.push({sql,values});
    if(sql.includes('SELECT r.claim_id,c.review_status')) return {rows:[{claim_id:'claim-r',review_status:status}]};
    if(sql.includes('SELECT r.claim_id,r.created_by,r.subject_theme_id')) return {rows:[{claim_id:'claim-r',created_by:'author-r',subject_theme_id:'theme-a',object_theme_id:'theme-b',review_status:status}]};
    if(sql.includes('SELECT r.claim_id,r.created_by,c.review_status')) return {rows:[{claim_id:'claim-r',created_by:'author-r',review_status:status}]};
    if(sql.includes('SELECT id,status FROM qke_theme_nodes')) return {rows:[{id:'theme-a',status:'published'},{id:'theme-b',status:'published'}]};
    if(sql.includes('SELECT count(*)::text AS count FROM claim_sources')) return {rows:[{count:'1'}]};
    if(sql.includes("UPDATE knowledge_claims SET review_status='under_review'")||sql.includes("UPDATE knowledge_claims SET review_status='approved'")||sql.includes("UPDATE knowledge_claims SET review_status='rejected'")) return {rows:[{id:'claim-r'}]};
    return {rows:[]};
  }};
}

test('theme relation submission transitions draft claim and records lifecycle event',async()=>{
  const db=relationDb('draft');
  const result=await submitThemeRelation(db,'relation-r','author-r');
  assert.equal(result.reviewStatus,'under_review');
  assert.ok(db.calls.some(x=>x.sql.includes("set_config('qke.event_type'")&&x.values[0]==='submitted'));
});

test('theme relation approval enforces independent reviewer, published endpoints and supporting citations',async()=>{
  const db=relationDb();
  const result=await approveThemeRelation(db,'relation-r','reviewer-r','Reviewer');
  assert.equal(result.reviewStatus,'approved');
  assert.ok(db.calls.some(x=>x.sql.includes("decision,rationale")&&x.values.includes('Reviewer')));
  await assert.rejects(()=>approveThemeRelation(db,'relation-r','author-r','Author'),/cannot approve their own relation/);
});

test('theme relation rejection requires rationale and records reviewer decision',async()=>{
  const db=relationDb();
  await assert.rejects(()=>rejectThemeRelation(db,'relation-r','reviewer-r','Reviewer',' '),/rationale is required/);
  const result=await rejectThemeRelation(db,'relation-r','reviewer-r','Reviewer','Evidence does not support this relation.');
  assert.equal(result.reviewStatus,'rejected');
  assert.ok(db.calls.some(x=>x.sql.includes("decision,rationale")&&x.values.includes('Evidence does not support this relation.')));
});
