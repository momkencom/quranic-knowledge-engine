import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { createThemeAssignment, createThemeRelation, submitThemeRelation, approveThemeRelation } from '../packages/shared/dist/theme-lifecycle.js';

const databaseUrl=process.env.DATABASE_URL;

async function ensureFixtureVerse(client) {
  const existing=await client.query('SELECT id,surah_number,ayah_number FROM quran_verses ORDER BY surah_number,ayah_number LIMIT 1');
  if(existing.rows[0]) return existing.rows[0];
  await client.query(`INSERT INTO quran_surahs(surah_number,name_ar,name_en,revelation_type,verse_count)
    VALUES(114,'سورة اختبار التكامل','Integration Fixture','meccan',6)
    ON CONFLICT(surah_number) DO NOTHING`);
  const inserted=await client.query(`INSERT INTO quran_verses(surah_number,ayah_number)
    VALUES(114,1) ON CONFLICT(surah_number,ayah_number) DO UPDATE SET surah_number=EXCLUDED.surah_number
    RETURNING id,surah_number,ayah_number`);
  return inserted.rows[0];
}

test('PostgreSQL serializes concurrent overlapping Quranic theme assignments and preserves request IDs', {skip:!databaseUrl}, async()=>{
  const pool=new pg.Pool({connectionString:databaseUrl,max:4});
  const setup=await pool.connect();
  const first=await pool.connect();
  const second=await pool.connect();
  let themeId,verseId,wordCount;
  try {
    const verse=await setup.query(`SELECT id,surah_number,ayah_number FROM quran_verses ORDER BY surah_number,ayah_number LIMIT 1`);
    assert.ok(verse.rows[0],'CI Quran seed must include canonical verses');
    verseId=verse.rows[0].id;
    const theme=await setup.query(`INSERT INTO qke_theme_nodes(slug,node_kind,created_by,updated_by)
      VALUES($1,'theme','themes-integration','themes-integration') RETURNING id`,[`integration-${randomUUID()}`]);
    themeId=theme.rows[0].id;

    const requestId=randomUUID();
    await first.query('BEGIN');
    await first.query("SELECT set_config('qke.request_id',$1,true),set_config('qke.actor_ref','themes-integration',true)",[requestId]);
    const input={themeId,surahNumber:verseRow.surah_number,ayahNumber:verseRow.ayah_number,
      spanStartWord:null,spanEndWord:null,assertionKind:'explicit',evidenceNote:'Integration test evidence.',
      annotationMethod:'human',confidence:0.8,sources:[]};
    const created=await createThemeAssignment(first,input,'integration-author');
    assert.ok(created.assignmentId);

    await second.query('BEGIN');
    const competing=createThemeAssignment(second,input,'integration-author-2')
      .then(()=>({unexpectedSuccess:true}),error=>({error}));
    await new Promise(resolve=>setTimeout(resolve,75));
    await first.query('COMMIT');
    const outcome=await competing;
    assert.ok(outcome.error,'second overlapping transaction must be rejected after advisory lock release');
    assert.match(outcome.error.message,/already covers this verse or an overlapping word span/);
    await second.query('ROLLBACK');

    const events=await setup.query('SELECT request_id FROM qke_theme_assignment_events WHERE assignment_id=$1',[created.assignmentId]);
    assert.equal(events.rows[0]?.request_id,requestId);
    await setup.query('BEGIN');
    await setup.query('SAVEPOINT audit_immutable');
    await assert.rejects(()=>setup.query('UPDATE qke_theme_assignment_events SET note=note WHERE assignment_id=$1',[created.assignmentId]),/append-only/);
    await setup.query('ROLLBACK TO SAVEPOINT audit_immutable');
    await setup.query('COMMIT');
    const count=await setup.query('SELECT count(*)::int AS count FROM qke_theme_assignments WHERE theme_id=$1 AND verse_id=$2',[themeId,verseId]);
    assert.equal(count.rows[0].count,1);
  } finally {
    await first.query('ROLLBACK').catch(()=>{});
    await second.query('ROLLBACK').catch(()=>{});
    if(themeId){
      await setup.query("UPDATE knowledge_claims c SET review_status='superseded' FROM qke_theme_assignments a WHERE a.claim_id=c.id AND a.theme_id=$1 AND c.review_status<>'superseded'",[themeId]).catch(()=>{});
      await setup.query("UPDATE qke_theme_nodes SET status='retired',updated_by='themes-integration-cleanup' WHERE id=$1 AND status<>'retired'",[themeId]).catch(()=>{});
    }
    setup.release(); first.release(); second.release(); await pool.end();
  }
});

test('PostgreSQL rolls back partial annotation creation when a source FK fails', {skip:!databaseUrl}, async()=>{
  const pool=new pg.Pool({connectionString:databaseUrl,max:2});
  const client=await pool.connect();
  let themeId,verse;
  try {
    verse=await ensureFixtureVerse(client);
    assert.ok(verse,'PostgreSQL canonical verse fixture must be available');
    const theme=await client.query(`INSERT INTO qke_theme_nodes(slug,node_kind,created_by,updated_by)
      VALUES($1,'theme','themes-rollback','themes-rollback') RETURNING id`,[`rollback-${randomUUID()}`]);
    themeId=theme.rows[0].id;
    await client.query('BEGIN');
    await assert.rejects(()=>createThemeAssignment(client,{
      themeId,surahNumber:verse.surah_number,ayahNumber:verse.ayah_number,
      spanStartWord:null,spanEndWord:null,assertionKind:'explicit',evidenceNote:'Rollback fixture.',
      annotationMethod:'human',confidence:null,sources:[{sourceReferenceId:randomUUID(),supportType:'supports',note:null}]
    },'rollback-author'));
    await client.query('ROLLBACK');
    const count=await client.query(`SELECT count(*)::int AS count FROM knowledge_claims
      WHERE subject_id=$1 AND object_id=$2 AND claim_kind='thematic_annotation'`,[verse.id,themeId]);
    assert.equal(count.rows[0].count,0,'claim insertion must roll back with failed source citation');
  } finally {
    await client.query('ROLLBACK').catch(()=>{});
    if(themeId) await client.query("UPDATE qke_theme_nodes SET status='retired',updated_by='themes-rollback-cleanup' WHERE id=$1",[themeId]).catch(()=>{});
    client.release(); await pool.end();
  }
});

test('PostgreSQL relation workflow records immutable request-correlated editorial audit events', {skip:!databaseUrl}, async()=>{
  const pool=new pg.Pool({connectionString:databaseUrl,max:2});
  const client=await pool.connect();
  let themeA,themeB,claimId,sourceId;
  const requestId=randomUUID();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('qke.request_id',$1,true),set_config('qke.actor_ref','themes-relation-integration',true)",[requestId]);
    const source=await client.query(`INSERT INTO sources(title,source_type,metadata)
      VALUES('Quranic Themes integration fixture','integration_test','{}'::jsonb) RETURNING id`);
    sourceId=source.rows[0].id;
    const reference=await client.query('INSERT INTO source_references(source_id,locator,quotation) VALUES($1,$2,$3) RETURNING id',
      [sourceId,'integration-test','Test-only supporting evidence.']);
    const first=await client.query(`INSERT INTO qke_theme_nodes(slug,node_kind,status,created_by,updated_by)
      VALUES($1,'theme','published','themes-relation-integration','themes-relation-integration') RETURNING id`,[`relation-a-${randomUUID()}`]);
    themeA=first.rows[0].id;
    const second=await client.query(`INSERT INTO qke_theme_nodes(slug,node_kind,status,created_by,updated_by)
      VALUES($1,'theme','published','themes-relation-integration','themes-relation-integration') RETURNING id`,[`relation-b-${randomUUID()}`]);
    themeB=second.rows[0].id;
    await client.query(`INSERT INTO qke_theme_labels(theme_id,locale,label,normalized_label,label_type)
      VALUES($1,'ar','موضوع تكاملي أ','موضوع تكاملي أ','preferred')`,[themeA]);

    const created=await createThemeRelation(client,{
      subjectThemeId:themeA,objectThemeId:themeB,relationType:'related_to',
      evidenceNote:'Integration test relation evidence.',
      sources:[{sourceReferenceId:reference.rows[0].id,supportType:'supports',note:'Fixture citation'}]
    },'relation-author');
    claimId=created.claimId;
    await submitThemeRelation(client,created.relationId,'relation-author');
    await client.query('COMMIT');

    await client.query('BEGIN');
    await client.query("SELECT set_config('qke.request_id',$1,true),set_config('qke.actor_ref','relation-reviewer',true)",[requestId]);
    await approveThemeRelation(client,created.relationId,'relation-reviewer','Integration Reviewer');
    await client.query('COMMIT');

    const events=await client.query(`SELECT event_type,actor_ref,request_id FROM qke_theme_editorial_events
      WHERE subject_type='relation' AND subject_id=$1 ORDER BY created_at,id`,[created.relationId]);
    assert.equal(events.rows.length,3);
    assert.deepEqual(new Set(events.rows.map(row=>row.event_type)),new Set(['created','submitted','approved']));
    assert.ok(events.rows.every(row=>row.request_id===requestId));
    assert.equal(events.rows[0].actor_ref,'themes-relation-integration');
    const labelEvents=await client.query(`SELECT event_type,request_id FROM qke_theme_editorial_events
      WHERE subject_type='label' AND theme_id=$1`,[themeA]);
    assert.equal(labelEvents.rows[0]?.event_type,'created');
    assert.equal(labelEvents.rows[0]?.request_id,requestId);
    const reviews=await client.query("SELECT decision FROM claim_reviews WHERE claim_id=$1 ORDER BY reviewed_at DESC LIMIT 1",[claimId]);
    assert.equal(reviews.rows[0]?.decision,'approve');
  } finally {
    await client.query('ROLLBACK').catch(()=>{});
    if(claimId) await client.query("UPDATE knowledge_claims SET review_status='superseded' WHERE id=$1",[claimId]).catch(()=>{});
    if(themeA) await client.query("UPDATE qke_theme_nodes SET status='retired',updated_by='themes-relation-cleanup' WHERE id=$1",[themeA]).catch(()=>{});
    if(themeB) await client.query("UPDATE qke_theme_nodes SET status='retired',updated_by='themes-relation-cleanup' WHERE id=$1",[themeB]).catch(()=>{});
    client.release(); await pool.end();
  }
});
