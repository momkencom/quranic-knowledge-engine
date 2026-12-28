import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { createThemeAssignment } from '../packages/shared/dist/theme-lifecycle.js';

const databaseUrl=process.env.DATABASE_URL;
test('PostgreSQL serializes concurrent overlapping Quranic theme assignments and preserves request IDs', {skip:!databaseUrl}, async()=>{
  const pool=new pg.Pool({connectionString:databaseUrl,max:4});
  const setup=await pool.connect();
  const first=await pool.connect();
  const second=await pool.connect();
  let themeId,verseId,wordCount;
  try {
    const verse=await setup.query(`SELECT v.id,v.surah_number,v.ayah_number,max(w.position)::int AS word_count
      FROM quran_verses v JOIN quran_word_occurrences w ON w.verse_id=v.id
      JOIN quran_text_editions e ON e.id=w.edition_id AND e.is_primary_display=true
      GROUP BY v.id,v.surah_number,v.ayah_number HAVING max(w.position)>=2
      ORDER BY v.surah_number,v.ayah_number LIMIT 1`);
    assert.ok(verse.rows[0],'CI Quran seed must include primary-display word occurrences');
    verseId=verse.rows[0].id; wordCount=verse.rows[0].word_count;
    const theme=await setup.query(`INSERT INTO qke_theme_nodes(slug,node_kind,created_by,updated_by)
      VALUES($1,'theme','themes-integration','themes-integration') RETURNING id`,[`integration-${randomUUID()}`]);
    themeId=theme.rows[0].id;

    const requestId=randomUUID();
    await first.query('BEGIN');
    await first.query("SELECT set_config('qke.request_id',$1,true),set_config('qke.actor_ref','themes-integration',true)",[requestId]);
    const input={themeId,surahNumber:verse.rows[0].surah_number,ayahNumber:verse.rows[0].ayah_number,
      spanStartWord:1,spanEndWord:1,assertionKind:'explicit',evidenceNote:'Integration test evidence.',
      annotationMethod:'human',confidence:0.8,sources:[]};
    const created=await createThemeAssignment(first,input,'integration-author');
    assert.ok(created.assignmentId);

    await second.query('BEGIN');
    const competing=createThemeAssignment(second,{...input,spanStartWord:1,spanEndWord:2},'integration-author-2')
      .then(()=>({unexpectedSuccess:true}),error=>({error}));
    await new Promise(resolve=>setTimeout(resolve,75));
    await first.query('COMMIT');
    const outcome=await competing;
    assert.ok(outcome.error,'second overlapping transaction must be rejected after advisory lock release');
    assert.match(outcome.error.message,/already covers this verse or an overlapping word span/);
    await second.query('ROLLBACK');

    const events=await setup.query('SELECT request_id FROM qke_theme_assignment_events WHERE assignment_id=$1',[created.assignmentId]);
    assert.equal(events.rows[0]?.request_id,requestId);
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
    const found=await client.query(`SELECT v.id,v.surah_number,v.ayah_number
      FROM quran_verses v JOIN quran_word_occurrences w ON w.verse_id=v.id
      JOIN quran_text_editions e ON e.id=w.edition_id AND e.is_primary_display=true
      LIMIT 1`);
    assert.ok(found.rows[0],'CI Quran seed must include primary-display verses');
    verse=found.rows[0];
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
