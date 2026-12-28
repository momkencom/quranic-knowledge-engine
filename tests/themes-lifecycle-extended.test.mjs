import test from 'node:test';
import assert from 'node:assert/strict';
import {
  updateThemeAssignment, supersedeThemeAssignment, createThemeLabel, updateThemeLabel, deleteThemeLabel,
  createThemeRelation, updateThemeRelation, supersedeThemeRelation, retireTheme
} from '../packages/shared/dist/theme-lifecycle.js';

test('assignment update locks draft, revalidates span and replaces provenance atomically', async () => {
  const calls=[];
  const db={async query(sql,values=[]){calls.push({sql,values});
    if(sql.includes('SELECT a.claim_id,a.theme_id,a.verse_id,c.review_status')) return {rows:[{claim_id:'claim-1',theme_id:'theme-old',verse_id:'verse-old',review_status:'draft'}]};
    if(sql.includes('SELECT id FROM quran_verses')) return {rows:[{id:'verse-new'}]};
    if(sql.includes('SELECT id FROM qke_theme_nodes')) return {rows:[{id:'theme-new'}]};
    if(sql.includes('SELECT a.span_start_word')) return {rows:[]};
    if(sql.includes('SELECT max(w.position)')) return {rows:[{count:'9'}]};
    return {rows:[{id:'ok'}]};
  }};
  const input={themeId:'theme-new',surahNumber:2,ayahNumber:4,spanStartWord:2,spanEndWord:5,
    assertionKind:'explicit',evidenceNote:'Refined evidence.',annotationMethod:'human',confidence:0.9,
    sources:[{sourceReferenceId:'source-1',supportType:'supports',note:'Evidence'}]};
  const result=await updateThemeAssignment(db,'assignment-1',input,'editor-1');
  assert.equal(result.reviewStatus,'draft');
  assert.ok(calls.some(x=>x.sql.includes('DELETE FROM claim_sources')));
  assert.ok(calls.some(x=>x.sql.includes('UPDATE qke_theme_assignments SET')));
  assert.ok(calls.some(x=>x.sql.includes('excludeAssignmentId')===false && x.sql.includes('a.id<>$3')));
  assert.ok(calls.some(x=>x.sql.includes("event_type,actor_ref,note,event_payload,request_id")));
});

test('assignment supersede requires rationale and records immutable event', async () => {
  const calls=[];
  const db={async query(sql,values=[]){calls.push({sql,values});
    if(sql.includes('SELECT a.claim_id,a.created_by,c.review_status')) return {rows:[{claim_id:'claim-1',created_by:'author-1',review_status:'approved'}]};
    if(sql.includes("UPDATE knowledge_claims SET review_status='superseded'")) return {rows:[{id:'claim-1'}]};
    return {rows:[]};
  }};
  await assert.rejects(()=>supersedeThemeAssignment(db,'assignment-1','reviewer-1',' '),/rationale is required/);
  const result=await supersedeThemeAssignment(db,'assignment-1','reviewer-1','Replaced by a more precise annotation.');
  assert.equal(result.reviewStatus,'superseded');
  assert.ok(calls.some(x=>x.sql.includes("event_type,actor_ref,note,event_payload,request_id")&&x.values.includes('Replaced by a more precise annotation.')));
});

test('theme label update and deletion preserve preferred Arabic label invariant', async () => {
  const updateCalls=[];
  const updateDb={async query(sql,values=[]){updateCalls.push({sql,values});
    if(sql.includes('SELECT id FROM qke_theme_nodes')) return {rows:[{id:'theme-1'}]};
    if(sql.includes('UPDATE qke_theme_labels')) return {rows:[{id:'label-1',theme_id:values[1],locale:values[2],label:values[3],normalized_label:values[4],label_type:values[5]}]};
    return {rows:[]};
  }};
  const updated=await updateThemeLabel(updateDb,'theme-1','label-1',{locale:'ar',label:'الإيمان  بالله',labelType:'preferred'},'editor-1');
  assert.equal(updated.label,'الإيمان  بالله');
  assert.equal(updateCalls.find(x=>x.sql.includes('UPDATE qke_theme_labels')).values[4],'الإيمان بالله');
  assert.ok(updateCalls.some(x=>x.sql.includes('UPDATE qke_theme_nodes SET updated_by')));

  const deleteDb={async query(sql){
    if(sql.includes('SELECT id FROM qke_theme_nodes')) return {rows:[{id:'theme-1'}]};
    if(sql.includes('SELECT locale,label_type')) return {rows:[{locale:'ar',label_type:'preferred'}]};
    if(sql.includes("SELECT id FROM qke_theme_labels")) return {rows:[]};
    return {rows:[]};
  }};
  await assert.rejects(()=>deleteThemeLabel(deleteDb,'theme-1','label-1','editor-1'),/retain a preferred Arabic label/);
});

test('semantic relation create, update and supersede retain claim provenance', async () => {
  const calls=[];
  const db={async query(sql,values=[]){calls.push({sql,values});
    if(sql.includes('SELECT id FROM qke_theme_nodes')) return {rows:[{id:'theme-a'},{id:'theme-b'}]};
    if(sql.includes('INSERT INTO knowledge_claims')) return {rows:[{id:'claim-1'}]};
    if(sql.includes('INSERT INTO qke_theme_relations')) return {rows:[{id:'relation-1'}]};
    if(sql.includes('SELECT r.claim_id,r.subject_theme_id,c.review_status')) return {rows:[{claim_id:'claim-1',subject_theme_id:'theme-a',review_status:'draft'}]};
    if(sql.includes('SELECT r.claim_id,r.created_by,c.review_status')) return {rows:[{claim_id:'claim-1',created_by:'author-1',review_status:'draft'}]};
    return {rows:[]};
  }};
  const source=[{sourceReferenceId:'source-1',supportType:'supports',note:'Tafsir evidence'}];
  const created=await createThemeRelation(db,{subjectThemeId:'theme-a',objectThemeId:'theme-b',relationType:'related_to',evidenceNote:'Evidence-backed relation.',sources:source},'editor-1');
  assert.equal(created.relationId,'relation-1');
  const updated=await updateThemeRelation(db,'relation-1',{objectThemeId:'theme-b',relationType:'part_of',evidenceNote:'Updated evidence.',sources:source},'editor-1');
  assert.equal(updated.reviewStatus,'draft');
  const superseded=await supersedeThemeRelation(db,'relation-1','reviewer-1','Relation no longer supported.');
  assert.equal(superseded.reviewStatus,'superseded');
  assert.ok(calls.some(x=>x.sql.includes('qke_theme_relations SET evidence_note=evidence_note')));
  assert.ok(calls.some(x=>x.sql.includes("decision,rationale")&&x.values.includes('Relation no longer supported.')));
});

test('theme retirement refuses published descendants and active approved annotations',async()=>{
  const descendantDb={async query(sql){
    if(sql.includes('WITH RECURSIVE tree')) return {rows:[{count:'1'}]};
    if(sql.includes('SELECT id,status FROM qke_theme_nodes')) return {rows:[{id:'theme-1',status:'published'}]};
    return {rows:[]};
  }};
  await assert.rejects(()=>retireTheme(descendantDb,'theme-1','admin-1'),/descendant themes/);
  const assignmentDb={async query(sql){
    if(sql.includes('WITH RECURSIVE tree')) return {rows:[{count:'0'}]};
    if(sql.includes('SELECT id,status FROM qke_theme_nodes')) return {rows:[{id:'theme-1',status:'published'}]};
    if(sql.includes('FROM qke_theme_assignments a')) return {rows:[{count:'1'}]};
    return {rows:[]};
  }};
  await assert.rejects(()=>retireTheme(assignmentDb,'theme-1','admin-1'),/active reviewed annotations/);
});

test('theme label creation locks draft theme and records normalized localized label',async()=>{
  const calls=[];
  const db={async query(sql,values=[]){calls.push({sql,values});
    if(sql.includes('SELECT id FROM qke_theme_nodes')) return {rows:[{id:'theme-1'}]};
    if(sql.includes('INSERT INTO qke_theme_labels')) return {rows:[{id:'label-1',theme_id:'theme-1',locale:'ar',label:'موضوع'}]};
    return {rows:[]};
  }};
  const result=await createThemeLabel(db,'theme-1',{locale:'ar',label:' موضوع  ',labelType:'alternate'},'editor-1');
  assert.equal(result.id,'label-1');
  assert.match(calls[0].sql,/FOR UPDATE/);
  assert.equal(calls.find(x=>x.sql.includes('INSERT INTO qke_theme_labels')).values[3],'موضوع');
  assert.ok(calls.some(x=>x.sql.includes('UPDATE qke_theme_nodes SET updated_by')));
});
