import { randomUUID } from 'node:crypto';
import { validateCreateThemeInput, validateThemeAssignmentInput, validateThemePatchInput } from '@qke/shared/quranic-themes';
import { createThemeDraft, updateThemeDraft, createThemeAssignment, updateThemeAssignment, supersedeThemeAssignment, createThemeLabel, updateThemeLabel, deleteThemeLabel, createThemeRelation, updateThemeRelation, submitThemeRelation, approveThemeRelation, rejectThemeRelation, supersedeThemeRelation, submitTheme, approveTheme, retireTheme, submitThemeAssignment, approveThemeAssignment, rejectThemeAssignment } from '@qke/shared/theme-lifecycle';
import type { McpToolDefinition } from './types.js';

async function withThemeTransaction<T>(ctx: Parameters<NonNullable<McpToolDefinition['execute']>>[1], work: (db: import('./types.js').McpDbClient) => Promise<T>): Promise<T> {
  return ctx.db.withTransaction(async db => {
    if (db.driver !== 'postgres') throw new Error('Quranic Themes editorial workflows require PostgreSQL.');
    await db.query("SELECT set_config('qke.request_id',$1,true),set_config('qke.actor_ref',$2,true)",[randomUUID(),ctx.principal.userId]);
    return work(db);
  });
}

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
    const result=await withThemeTransaction(c,async db=>createThemeDraft(db,{
      parentId:parent,slug:sharedInput.slug,nodeKind:sharedInput.nodeKind,
      definition:sharedInput.definition,scopeNote:sharedInput.scopeNote,sortOrder:sharedInput.sortOrder,
      labels:sharedInput.labels.map(label=>({locale:label.locale,label:label.label,normalizedLabel:label.normalizedLabel,labelType:label.labelType}))
    },c.principal.userId));
    return{text:`Created theme draft ${slug}.`,data:{theme:result}};
  }),
  tool('quran_submit_theme','Submit Quranic theme for review','themes:write',{themeId:{type:'string',format:'uuid'}},['themeId'],async(a,c)=>{
    const id=uuid(a,'themeId');const r=await withThemeTransaction(c,db=>submitTheme(db,id,c.principal.userId));return{text:'Theme submitted for independent review.',data:{theme:r}};
  }),
  tool('quran_approve_theme','Approve Quranic theme','themes:review',{themeId:{type:'string',format:'uuid'}},['themeId'],async(a,c)=>{
    const id=uuid(a,'themeId');const r=await withThemeTransaction(c,db=>approveTheme(db,id,c.principal.userId));return{text:'Theme independently approved and published.',data:{theme:r}};
  }),
  tool('quran_retire_theme','Retire Quranic theme','themes:admin',{themeId:{type:'string',format:'uuid'}},['themeId'],async(a,c)=>{
    const id=uuid(a,'themeId');const r=await withThemeTransaction(c,db=>retireTheme(db,id,c.principal.userId));return{text:'Theme retired.',data:{theme:r}};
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
    const r=await withThemeTransaction(c,db=>createThemeAssignment(db,sharedInput,c.principal.userId));
    return{text:`Created draft annotation for ${surah}:${ayah}.`,data:{assignment:r}};
  }),
  tool('quran_submit_theme_assignment','Submit theme annotation for review','themes:write',{assignmentId:{type:'string',format:'uuid'}},['assignmentId'],async(a,c)=>{
    const id=uuid(a,'assignmentId');
    const r=await withThemeTransaction(c,db=>submitThemeAssignment(db,id,c.principal.userId));
    return{text:'Annotation submitted for independent review.',data:{assignment:r}};
  }),
  tool('quran_approve_theme_assignment','Approve Quranic theme annotation','themes:review',{assignmentId:{type:'string',format:'uuid'}},['assignmentId'],async(a,c)=>{
    const id=uuid(a,'assignmentId');
    const r=await withThemeTransaction(c,db=>approveThemeAssignment(db,id,c.principal.userId,c.principal.displayName));
    return{text:'Annotation independently approved.',data:{assignment:r}};
  }),
  tool('quran_reject_theme_assignment','Reject Quranic theme annotation','themes:review',{assignmentId:{type:'string',format:'uuid'},rationale:{type:'string',minLength:1,maxLength:8000}},['assignmentId','rationale'],async(a,c)=>{
    const id=uuid(a,'assignmentId'),rationale=text(a,'rationale');
    const r=await withThemeTransaction(c,db=>rejectThemeAssignment(db,id,c.principal.userId,c.principal.displayName,rationale));
    return{text:'Annotation rejected; rationale recorded.',data:{assignment:r}};
  }),

  tool('quran_update_theme_assignment','Update draft Quranic theme annotation','themes:write',{
    assignmentId:{type:'string',format:'uuid'},themeId:{type:'string',format:'uuid'},
    surah:{type:'integer',minimum:1,maximum:114},ayah:{type:'integer',minimum:1,maximum:286},
    spanStartWord:{type:'integer',minimum:1},spanEndWord:{type:'integer',minimum:1},
    assertionKind:{type:'string',enum:['explicit','implicit']},evidenceNote:{type:'string',minLength:1,maxLength:8000},
    annotationMethod:{type:'string',enum:['human','llm_suggested','imported_original']},
    confidence:{type:'number',minimum:0,maximum:1},
    sources:{type:'array',minItems:1,maxItems:20,items:{type:'object',properties:{
      sourceReferenceId:{type:'string',format:'uuid'},supportType:{type:'string',enum:['supports','contradicts','contextualizes','quotes']},note:{type:'string',maxLength:2000}
    },required:['sourceReferenceId'],additionalProperties:false}}
  },['assignmentId','themeId','surah','ayah','assertionKind','evidenceNote'],async(a,c)=>{
    const id=uuid(a,'assignmentId');
    const value=validateThemeAssignmentInput({...a,surahNumber:Number(a.surah),ayahNumber:Number(a.ayah)});
    const result=await withThemeTransaction(c,db=>updateThemeAssignment(db,id,value,c.principal.userId));
    return{text:'Draft Quranic annotation updated.',data:{assignment:result}};
  }),
  tool('quran_supersede_theme_assignment','Supersede Quranic theme annotation','themes:review',{
    assignmentId:{type:'string',format:'uuid'},rationale:{type:'string',minLength:1,maxLength:8000}
  },['assignmentId','rationale'],async(a,c)=>{
    const id=uuid(a,'assignmentId'),rationale=text(a,'rationale');
    const result=await withThemeTransaction(c,db=>supersedeThemeAssignment(db,id,c.principal.userId,rationale));
    return{text:'Theme annotation superseded; history retained.',data:{assignment:result}};
  },true),
  tool('quran_update_theme_label','Update localized Quranic theme label','themes:write',{
    themeId:{type:'string',format:'uuid'},labelId:{type:'string',format:'uuid'},
    locale:{type:'string',minLength:2,maxLength:16},label:{type:'string',minLength:1,maxLength:240},
    labelType:{type:'string',enum:['preferred','alternate','transliteration','keyword']}
  },['themeId','labelId','locale','label','labelType'],async(a,c)=>{
    const result=await withThemeTransaction(c,db=>updateThemeLabel(db,uuid(a,'themeId'),uuid(a,'labelId'),{
      locale:text(a,'locale',16),label:text(a,'label',240),
      labelType:(typeof a.labelType==='string'?a.labelType:'alternate') as 'preferred'|'alternate'|'transliteration'|'keyword'
    },c.principal.userId));
    return{text:'Localized theme label updated.',data:{label:result}};
  }),
  tool('quran_delete_theme_label','Delete localized Quranic theme label','themes:write',{
    themeId:{type:'string',format:'uuid'},labelId:{type:'string',format:'uuid'}
  },['themeId','labelId'],async(a,c)=>{
    const result=await withThemeTransaction(c,db=>deleteThemeLabel(db,uuid(a,'themeId'),uuid(a,'labelId'),c.principal.userId));
    return{text:'Localized theme label deleted.',data:{label:result}};
  },true),
  tool('quran_create_theme_relation','Create evidence-backed Quranic theme relation','themes:write',{
    subjectThemeId:{type:'string',format:'uuid'},objectThemeId:{type:'string',format:'uuid'},
    relationType:{type:'string',enum:['related_to','overlaps_with','contrasts_with','prerequisite_for','part_of','manifestation_of','cause_of','result_of']},
    evidenceNote:{type:'string',minLength:1,maxLength:8000},
    sources:{type:'array',minItems:1,maxItems:20,items:{type:'object',properties:{
      sourceReferenceId:{type:'string',format:'uuid'},supportType:{type:'string',enum:['supports','contradicts','contextualizes','quotes']},note:{type:'string',maxLength:2000}
    },required:['sourceReferenceId'],additionalProperties:false}}
  },['subjectThemeId','objectThemeId','relationType','evidenceNote','sources'],async(a,c)=>{
    const sources=Array.isArray(a.sources)?a.sources.map(raw=>{
      const x=raw as Record<string,unknown>;
      return{sourceReferenceId:text(x,'sourceReferenceId',36),supportType:typeof x.supportType==='string'?x.supportType:'supports',note:typeof x.note==='string'?x.note:null};
    }):[];
    const result=await withThemeTransaction(c,db=>createThemeRelation(db,{
      subjectThemeId:uuid(a,'subjectThemeId'),objectThemeId:uuid(a,'objectThemeId'),
      relationType:text(a,'relationType',64),evidenceNote:text(a,'evidenceNote'),sources
    },c.principal.userId));
    return{text:'Evidence-backed Quranic theme relation created as a draft.',data:{relation:result}};
  }),
  tool('quran_update_theme_relation','Update draft Quranic theme relation','themes:write',{
    relationId:{type:'string',format:'uuid'},objectThemeId:{type:'string',format:'uuid'},
    relationType:{type:'string',enum:['related_to','overlaps_with','contrasts_with','prerequisite_for','part_of','manifestation_of','cause_of','result_of']},
    evidenceNote:{type:'string',minLength:1,maxLength:8000},
    sources:{type:'array',maxItems:20,items:{type:'object',properties:{
      sourceReferenceId:{type:'string',format:'uuid'},supportType:{type:'string',enum:['supports','contradicts','contextualizes','quotes']},note:{type:'string',maxLength:2000}
    },required:['sourceReferenceId'],additionalProperties:false}}
  },['relationId','objectThemeId','relationType','evidenceNote','sources'],async(a,c)=>{
    const sources=Array.isArray(a.sources)?a.sources.map(raw=>{
      const x=raw as Record<string,unknown>;
      return{sourceReferenceId:text(x,'sourceReferenceId',36),supportType:typeof x.supportType==='string'?x.supportType:'supports',note:typeof x.note==='string'?x.note:null};
    }):[];
    const result=await withThemeTransaction(c,db=>updateThemeRelation(db,uuid(a,'relationId'),{
      objectThemeId:uuid(a,'objectThemeId'),relationType:text(a,'relationType',64),evidenceNote:text(a,'evidenceNote'),sources
    },c.principal.userId));
    return{text:'Draft Quranic theme relation updated.',data:{relation:result}};
  }),
  tool('quran_supersede_theme_relation','Supersede Quranic theme relation','themes:review',{
    relationId:{type:'string',format:'uuid'},rationale:{type:'string',minLength:1,maxLength:8000}
  },['relationId','rationale'],async(a,c)=>{
    const result=await withThemeTransaction(c,db=>supersedeThemeRelation(db,uuid(a,'relationId'),c.principal.userId,text(a,'rationale')));
    return{text:'Quranic theme relation superseded; claim history retained.',data:{relation:result}};
  },true),


  tool('quran_update_theme','Update draft Quranic theme node','themes:write',{
    themeId:{type:'string',format:'uuid'},slug:{type:'string',maxLength:120},
    nodeKind:{type:'string',enum:['domain','category','theme','concept','other']},
    parentId:{type:['string','null'],format:'uuid'},definition:{type:['string','null'],maxLength:8000},
    scopeNote:{type:['string','null'],maxLength:8000},sortOrder:{type:'integer',minimum:0,maximum:1000000}
  },['themeId'],async(a,c)=>{
    const id=uuid(a,'themeId');
    const patch=validateThemePatchInput(a);
    const result=await withThemeTransaction(c,db=>updateThemeDraft(db,id,patch,c.principal.userId));
    return{text:'Draft Quranic theme updated.',data:{theme:result}};
  }),


  tool('quran_submit_theme_relation','Submit Quranic theme relation for review','themes:write',{
    relationId:{type:'string',format:'uuid'}
  },['relationId'],async(a,c)=>{
    const result=await withThemeTransaction(c,db=>submitThemeRelation(db,uuid(a,'relationId'),c.principal.userId));
    return{text:'Theme relation submitted for independent review.',data:{relation:result}};
  }),
  tool('quran_approve_theme_relation','Approve evidence-backed Quranic theme relation','themes:review',{
    relationId:{type:'string',format:'uuid'}
  },['relationId'],async(a,c)=>{
    const result=await withThemeTransaction(c,db=>approveThemeRelation(db,uuid(a,'relationId'),c.principal.userId,c.principal.displayName));
    return{text:'Theme relation independently approved.',data:{relation:result}};
  }),
  tool('quran_reject_theme_relation','Reject Quranic theme relation','themes:review',{
    relationId:{type:'string',format:'uuid'},rationale:{type:'string',minLength:1,maxLength:8000}
  },['relationId','rationale'],async(a,c)=>{
    const result=await withThemeTransaction(c,db=>rejectThemeRelation(db,uuid(a,'relationId'),c.principal.userId,c.principal.displayName,text(a,'rationale')));
    return{text:'Theme relation rejected; rationale recorded.',data:{relation:result}};
  }),

  tool('quran_create_theme_label','Add localized Quranic theme label','themes:write',{
    themeId:{type:'string',format:'uuid'},locale:{type:'string',minLength:2,maxLength:16},
    label:{type:'string',minLength:1,maxLength:240},
    labelType:{type:'string',enum:['preferred','alternate','transliteration','keyword']}
  },['themeId','locale','label'],async(a,c)=>{
    const result=await withThemeTransaction(c,db=>createThemeLabel(db,uuid(a,'themeId'),{
      locale:text(a,'locale',16),label:text(a,'label',240),
      labelType:(typeof a.labelType==='string'?a.labelType:'alternate') as 'preferred'|'alternate'|'transliteration'|'keyword'
    },c.principal.userId));
    return{text:'Localized Quranic theme label created.',data:{label:result}};
  }),

];
