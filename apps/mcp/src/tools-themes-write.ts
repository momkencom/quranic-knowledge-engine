import { validateCreateThemeInput, validateThemeAssignmentInput } from '@qke/shared/quranic-themes';
import { createThemeDraft, assertNoOverlappingThemeAssignment, submitTheme, approveTheme, retireTheme } from '@qke/shared/theme-lifecycle';
import type { McpToolDefinition } from './types.js';

const text = (a: Record<string, unknown>, k: string, max = 8000) => {
  const v = typeof a[k] === 'string' ? a[k].trim() : '';
  if (!v || v.length > max) throw new Error(`${k} is required (max ${max}).`);
  return v;
};
const uuid = (a: Record<string, unknown>, k: string) => {
  const v = text(a, k, 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)) throw new Error(`${k} must be a UUID.`);
  return v;
};
function tool(name: string, title: string, scope: 'themes:write'|'themes:review'|'themes:admin', properties: Record<string,unknown>, required: string[], execute: McpToolDefinition['execute'], destructive = false): McpToolDefinition {
  return { name,title,titleAr:title,description:`${title}. Changes Quranic editorial data and requires explicit confirmation.`,domain:'themes',requiredScope:scope,readOnly:false,destructive,defaultRequiresConfirmation:true,defaultRateLimitPerMin:12,inputSchema:{type:'object',properties,required,additionalProperties:false},buildPreview:async args=>({summary:`${title}; review the exact arguments before confirming.`,after:args,warnings:['Editorial changes require explicit confirmation.']}),execute };
}

export const QURANIC_THEME_WRITE_TOOLS: McpToolDefinition[] = [
  tool('quran_create_theme','Create Quranic theme draft','themes:write',{
    slug:{type:'string',maxLength:120},nodeKind:{type:'string',enum:['domain','category','theme','concept','other']},parentId:{type:'string',format:'uuid'},definition:{type:'string',maxLength:8000},scopeNote:{type:'string',maxLength:8000},sortOrder:{type:'integer',minimum:0},
    labels:{type:'array',minItems:1,maxItems:20,items:{type:'object',properties:{locale:{type:'string'},label:{type:'string',maxLength:240},labelType:{type:'string',enum:['preferred','alternate','transliteration','keyword']}},required:['locale','label'],additionalProperties:false}}
  },['slug','labels'],async(a,c)=>{
    const slug=text(a,'slug',120).toLowerCase(); if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('slug must be lowercase kebab-case.');
    const kind=typeof a.nodeKind==='string'?a.nodeKind:'theme'; if(!['domain','category','theme','concept','other'].includes(kind)) throw new Error('Invalid nodeKind.');
    const sharedInput=validateCreateThemeInput({...a,nodeKind:kind});
    if(!Array.isArray(a.labels)||!a.labels.length||a.labels.length>20) throw new Error('One to twenty labels are required.');
    const labels=a.labels.map(raw=>{if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid label.');const x=raw as Record<string,unknown>;const locale=typeof x.locale==='string'?x.locale.trim().toLowerCase():'';const label=typeof x.label==='string'?x.label.trim():'';const type=typeof x.labelType==='string'?x.labelType:'alternate';if(!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(locale)||!label||label.length>240||!['preferred','alternate','transliteration','keyword'].includes(type))throw new Error('Invalid localized label.');return{locale,label,type,normalized:label.normalize('NFKC').replace(/\s+/g,' ').trim()};});
    if(!labels.some(x=>x.locale==='ar'&&x.type==='preferred'))throw new Error('A preferred Arabic label is required.');
    const parent=a.parentId?uuid(a,'parentId'):null;
    const result=await c.db.withTransaction(async db=>createThemeDraft(db,{
      parentId:parent,slug:sharedInput.slug,nodeKind:sharedInput.nodeKind,
      definition:sharedInput.definition,scopeNote:sharedInput.scopeNote,sortOrder:sharedInput.sortOrder,
      labels:sharedInput.labels.map(label=>({locale:label.locale,label:label.label,normalizedLabel:label.normalizedLabel,labelType:label.labelType}))
    },c.principal.userId));
    return{text:`Created theme draft ${slug}.`,data:{theme:result}};
  }),
  tool('quran_submit_theme','Submit Quranic theme for review','themes:write',{themeId:{type:'string',format:'uuid'}},['themeId'],async(a,c)=>{
    const id=uuid(a,'themeId');const r=await c.db.withTransaction(db=>submitTheme(db,id,c.principal.userId));return{text:'Theme submitted for independent review.',data:{theme:r}};
  }),
  tool('quran_approve_theme','Approve Quranic theme','themes:review',{themeId:{type:'string',format:'uuid'}},['themeId'],async(a,c)=>{
    const id=uuid(a,'themeId');const r=await c.db.withTransaction(db=>approveTheme(db,id,c.principal.userId));return{text:'Theme independently approved and published.',data:{theme:r}};
  }),
  tool('quran_retire_theme','Retire Quranic theme','themes:admin',{themeId:{type:'string',format:'uuid'}},['themeId'],async(a,c)=>{
    const id=uuid(a,'themeId');const r=await c.db.withTransaction(db=>retireTheme(db,id,c.principal.userId));return{text:'Theme retired.',data:{theme:r}};
  },true),
  tool('quran_create_theme_assignment','Create Quranic theme annotation','themes:write',{
    themeId:{type:'string',format:'uuid'},surah:{type:'integer',minimum:1,maximum:114},ayah:{type:'integer',minimum:1,maximum:286},spanStartWord:{type:'integer',minimum:1},spanEndWord:{type:'integer',minimum:1},assertionKind:{type:'string',enum:['explicit','implicit']},evidenceNote:{type:'string',minLength:1,maxLength:8000},annotationMethod:{type:'string',enum:['human','llm_suggested','imported_original']},confidence:{type:'number',minimum:0,maximum:1},sources:{type:'array',minItems:1,maxItems:20,items:{type:'object',properties:{sourceReferenceId:{type:'string',format:'uuid'},supportType:{type:'string',enum:['supports','contradicts','contextualizes','quotes']},note:{type:'string',maxLength:2000}},required:['sourceReferenceId'],additionalProperties:false}}
  },['themeId','surah','ayah','assertionKind','evidenceNote','sources'],async(a,c)=>{
    const sharedInput=validateThemeAssignmentInput({...a,themeId:uuid(a,'themeId'),surahNumber:Number(a.surah),ayahNumber:Number(a.ayah)});
    const theme=sharedInput.themeId,surah=sharedInput.surahNumber,ayah=sharedInput.ayahNumber;
    const note=sharedInput.evidenceNote,method=sharedInput.annotationMethod,confidence=sharedInput.confidence;
    const start=sharedInput.spanStartWord,end=sharedInput.spanEndWord;
    if(!sharedInput.sources.length||sharedInput.sources.length>20)throw new Error('One to twenty source citations are required.');
    const sources=sharedInput.sources.map(x=>({sourceReferenceId:x.sourceReferenceId,support:x.supportType,note:x.note}));
    const r=await c.db.withTransaction(async db=>{const v=await db.query<{id:string}>('SELECT id FROM quran_verses WHERE surah_number=$1 AND ayah_number=$2',[surah,ayah]);if(!v.rows[0])throw new Error('Canonical Quran verse not found.');const t=await db.query("SELECT id FROM qke_theme_nodes WHERE id=$1 AND status IN ('draft','under_review','published') FOR SHARE",[theme]);if(!t.rows[0])throw new Error('Theme not found.');await assertNoOverlappingThemeAssignment(db,{themeId:theme,verseId:v.rows[0].id,spanStartWord:start,spanEndWord:end});if(start!==null){const w=await db.query<{count:string}>(`SELECT max(w.position)::text AS count FROM quran_word_occurrences w JOIN quran_text_editions e ON e.id=w.edition_id WHERE w.verse_id=$1 AND e.is_primary_display=true`,[v.rows[0].id]);if(!Number(w.rows[0]?.count??0)||end!>Number(w.rows[0]!.count))throw new Error('Word span exceeds canonical verse word occurrences.');}
      const claim=await db.query<{id:string}>(`INSERT INTO knowledge_claims(subject_type,subject_id,predicate,object_type,object_id,claim_kind,methodology,confidence,review_status) VALUES('quran_verse',$1,'has_theme','qke_theme',$2,'thematic_annotation',$3,$4,'draft') RETURNING id`,[v.rows[0].id,theme,method,confidence]);const claimId=claim.rows[0]!.id;for(const x of sources)await db.query('INSERT INTO claim_sources(claim_id,source_reference_id,support_type,note) VALUES($1,$2,$3,$4)',[claimId,x.sourceReferenceId,x.support,x.note]);const as=await db.query<{id:string}>(`INSERT INTO qke_theme_assignments(theme_id,verse_id,span_start_word,span_end_word,assertion_kind,evidence_note,annotation_method,confidence,claim_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,[theme,v.rows[0].id,start,end,a.assertionKind,note,method,confidence,claimId,c.principal.userId]);await db.query("INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note) VALUES($1,'created',$2,'Created as draft annotation through MCP.')",[as.rows[0]!.id,c.principal.userId]);return{assignmentId:as.rows[0]!.id,claimId,reviewStatus:'draft'};});return{text:`Created draft annotation for ${surah}:${ayah}.`,data:{assignment:r}};
  }),
  tool('quran_submit_theme_assignment','Submit theme annotation for review','themes:write',{assignmentId:{type:'string',format:'uuid'}},['assignmentId'],async(a,c)=>{
    const id=uuid(a,'assignmentId');const r=await c.db.withTransaction(async db=>{const q=await db.query<{claim_id:string}>('SELECT claim_id FROM qke_theme_assignments WHERE id=$1 FOR UPDATE',[id]);if(!q.rows[0])throw new Error('Theme assignment not found.');const u=await db.query("UPDATE knowledge_claims SET review_status='under_review' WHERE id=$1 AND review_status IN ('draft','rejected') RETURNING id",[q.rows[0].claim_id]);if(!u.rows[0])throw new Error('Only draft or returned annotations can be submitted.');await db.query("INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note) VALUES($1,'submitted',$2,'Submitted for independent review through MCP.')",[id,c.principal.userId]);return{assignmentId:id,reviewStatus:'under_review'};});return{text:'Annotation submitted for independent review.',data:{assignment:r}};
  }),
  tool('quran_approve_theme_assignment','Approve Quranic theme annotation','themes:review',{assignmentId:{type:'string',format:'uuid'}},['assignmentId'],async(a,c)=>{
    const id=uuid(a,'assignmentId');const r=await c.db.withTransaction(async db=>{const q=await db.query<{claim_id:string;created_by:string;theme_id:string;review_status:string}>(`SELECT a.claim_id,a.created_by,a.theme_id,c.review_status FROM qke_theme_assignments a JOIN knowledge_claims c ON c.id=a.claim_id WHERE a.id=$1 FOR UPDATE OF a,c`,[id]);const x=q.rows[0];if(!x)throw new Error('Theme assignment not found.');if(x.created_by===c.principal.userId)throw new Error('Authors cannot approve their own annotations.');if(x.review_status!=='under_review')throw new Error('Annotation is not under review.');const t=await db.query<{status:string}>('SELECT status FROM qke_theme_nodes WHERE id=$1',[x.theme_id]);if(t.rows[0]?.status!=='published')throw new Error('Theme must be published before annotation approval.');const s=await db.query<{count:string}>("SELECT count(*)::text AS count FROM claim_sources WHERE claim_id=$1 AND support_type IN ('supports','quotes')",[x.claim_id]);if(Number(s.rows[0]?.count??0)<1)throw new Error('At least one supporting source is required.');await db.query("UPDATE knowledge_claims SET review_status='approved' WHERE id=$1",[x.claim_id]);await db.query("INSERT INTO claim_reviews(claim_id,reviewer_label,decision,rationale) VALUES($1,$2,'approve','Approved through MCP Quranic Themes workflow.')",[x.claim_id,c.principal.displayName]);await db.query("INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note) VALUES($1,'approved',$2,'Independent reviewer approved through MCP.')",[id,c.principal.userId]);return{assignmentId:id,reviewStatus:'approved'};});return{text:'Annotation independently approved.',data:{assignment:r}};
  }),
  tool('quran_reject_theme_assignment','Reject Quranic theme annotation','themes:review',{assignmentId:{type:'string',format:'uuid'},rationale:{type:'string',minLength:1,maxLength:8000}},['assignmentId','rationale'],async(a,c)=>{
    const id=uuid(a,'assignmentId'),rationale=text(a,'rationale');const r=await c.db.withTransaction(async db=>{const q=await db.query<{claim_id:string;created_by:string;review_status:string}>(`SELECT a.claim_id,a.created_by,c.review_status FROM qke_theme_assignments a JOIN knowledge_claims c ON c.id=a.claim_id WHERE a.id=$1 FOR UPDATE OF a,c`,[id]);const x=q.rows[0];if(!x)throw new Error('Theme assignment not found.');if(x.created_by===c.principal.userId)throw new Error('Authors cannot reject their own annotations.');if(x.review_status!=='under_review')throw new Error('Annotation is not under review.');await db.query("UPDATE knowledge_claims SET review_status='rejected' WHERE id=$1",[x.claim_id]);await db.query("INSERT INTO claim_reviews(claim_id,reviewer_label,decision,rationale) VALUES($1,$2,'reject',$3)",[x.claim_id,c.principal.displayName,rationale]);await db.query("INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note) VALUES($1,'rejected',$2,$3)",[id,c.principal.userId,rationale]);return{assignmentId:id,reviewStatus:'rejected'};});return{text:'Annotation rejected; rationale recorded.',data:{assignment:r}};
  })
];
