import type { McpToolDefinition } from './types.js';

function stringArg(args: Record<string, unknown>, key: string): string {
  return typeof args[key] === 'string' ? args[key].trim() : '';
}

function boundedInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/**
 * Read-only access to Midad-authored, reviewed Quranic themes.
 * Drafts, rejected annotations, and third-party theme datasets are never exposed.
 */
const QURANIC_THEME_TOOLS_READ: McpToolDefinition[] = [
  {
    name: 'quran_list_themes',
    title: 'List Published Quranic Themes',
    titleAr: 'قائمة الموضوعات القرآنية المنشورة',
    description: 'List Midad-authored published theme taxonomy nodes. Supports parent, locale, and label search filters. Does not expose drafts or imported third-party theme datasets.',
    domain: 'themes',
    requiredScope: 'themes:read',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        parentId: { type: 'string', description: 'Optional parent theme UUID. Omit to list all published themes, including root nodes.' },
        locale: { type: 'string', description: 'Label locale, such as ar or en. Defaults to ar.' },
        search: { type: 'string', description: 'Optional substring search over published labels and slugs.' },
        limit: { type: 'integer', minimum: 1, maximum: 100 }
      }
    },
    execute: async (args, ctx) => {
      const parentId = stringArg(args, 'parentId');
      const locale = stringArg(args, 'locale') || 'ar';
      const search = stringArg(args, 'search');
      const limit = boundedInt(args.limit, 50, 1, 100);
      const values: unknown[] = [locale];
      const clauses = ["n.status = 'published'"];
      if (parentId) {
        values.push(parentId);
        clauses.push(`n.parent_id = $${values.length}`);
      } else if (args.parentId === null) {
        clauses.push('n.parent_id IS NULL');
      }
      if (search) {
        values.push(`%${search.toLocaleLowerCase()}%`);
        clauses.push(`(LOWER(n.slug) LIKE $${values.length} OR EXISTS (
          SELECT 1 FROM qke_theme_labels sx
          WHERE sx.theme_id = n.id AND sx.locale = $1 AND LOWER(sx.normalized_label) LIKE $${values.length}
        ))`);
      }
      values.push(limit);
      const result = await ctx.db.query<Record<string, unknown>>(
        `SELECT n.id,n.parent_id,n.slug,n.node_kind,n.definition,n.scope_note,n.sort_order,
                l.locale,l.label,l.label_type
         FROM qke_theme_nodes n
         LEFT JOIN qke_theme_labels l ON l.theme_id=n.id AND l.locale=$1
         WHERE ${clauses.join(' AND ')}
         ORDER BY n.parent_id NULLS FIRST,n.sort_order,n.slug,l.label_type
         LIMIT $${values.length}`,
        values
      );
      return {
        text: `Returned ${result.rows.length} published Quranic theme rows.`,
        data: { themes: result.rows, locale, total: result.rows.length }
      };
    }
  },
  {
    name: 'quran_get_ayah_themes',
    title: 'Get Themes for a Quran Ayah',
    titleAr: 'موضوعات آية قرآنية',
    description: 'Retrieve Midad-authored published theme annotations for a surah and ayah. Only approved claims are returned; word spans are inclusive.',
    domain: 'themes',
    requiredScope: 'themes:read',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        surah: { type: 'integer', minimum: 1, maximum: 114 },
        ayah: { type: 'integer', minimum: 1 },
        locale: { type: 'string', description: 'Label locale. Defaults to ar.' }
      },
      required: ['surah', 'ayah']
    },
    execute: async (args, ctx) => {
      const surah = boundedInt(args.surah, 0, 1, 114);
      const ayah = boundedInt(args.ayah, 0, 1, 286);
      const locale = stringArg(args, 'locale') || 'ar';
      if (!surah || !ayah) throw new Error('A valid surah and ayah are required.');
      const result = await ctx.db.query<Record<string, unknown>>(
        `SELECT v.surah_number,v.ayah_number,n.id AS theme_id,n.parent_id,n.slug,n.node_kind,
                l.label,l.locale,a.span_start_word,a.span_end_word,a.assertion_kind,
                a.evidence_note,a.annotation_method,a.confidence
         FROM quran_verses v
         JOIN qke_theme_assignments a ON a.verse_id=v.id
         JOIN qke_theme_nodes n ON n.id=a.theme_id AND n.status='published'
         JOIN knowledge_claims c ON c.id=a.claim_id AND c.review_status='approved'
         LEFT JOIN qke_theme_labels l ON l.theme_id=n.id AND l.locale=$3 AND l.label_type='preferred'
         WHERE v.surah_number=$1 AND v.ayah_number=$2
         ORDER BY n.slug,a.span_start_word NULLS FIRST`,
        [surah, ayah, locale]
      );
      return {
        text: result.rows.length
          ? `Found ${result.rows.length} approved theme annotations for ${surah}:${ayah}.`
          : `No approved Midad theme annotations found for ${surah}:${ayah}.`,
        data: { surah, ayah, annotations: result.rows, total: result.rows.length }
      };
    }
  },

  {
    name:'quran_list_theme_relations',
    title:'List Published Quranic Theme Relations',
    titleAr:'قائمة العلاقات الموضوعية المنشورة',
    description:'List evidence-backed semantic relations between published Midad Quranic themes. Only approved relations are visible.',
    domain:'themes',
    requiredScope:'themes:read',
    readOnly:true,
    inputSchema:{type:'object',properties:{themeId:{type:'string',format:'uuid'},limit:{type:'integer',minimum:1,maximum:100}},required:['themeId'],additionalProperties:false},
    execute:async(args,ctx)=>{
      const themeId=stringArg(args,'themeId');
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(themeId)) throw new Error('themeId must be a UUID.');
      const limit=boundedInt(args.limit,50,1,100);
      const result=await ctx.db.query<Record<string,unknown>>(
        `SELECT r.id,r.subject_theme_id,r.relation_type,r.object_theme_id,r.evidence_note,
                sn.slug AS subject_slug,onode.slug AS object_slug
         FROM qke_theme_relations r
         JOIN knowledge_claims c ON c.id=r.claim_id AND c.review_status='approved'
         JOIN qke_theme_nodes sn ON sn.id=r.subject_theme_id AND sn.status='published'
         JOIN qke_theme_nodes onode ON onode.id=r.object_theme_id AND onode.status='published'
         WHERE r.subject_theme_id=$1 OR r.object_theme_id=$1
         ORDER BY r.relation_type,r.id LIMIT $2`,[themeId,limit]);
      return{text:`Returned ${result.rows.length} approved Quranic theme relations.`,data:{themeId,relations:result.rows,total:result.rows.length}};
    }
  },
,

  {
    name:'quran_get_theme_assignment',
    title:'Get Quranic Theme Annotation Record',
    titleAr:'تفاصيل إسناد موضوع قرآني',
    description:'Retrieve a single Quranic theme annotation and its provenance for editorial review.',
    domain:'themes',
    requiredScope:'themes:review',
    readOnly:true,
    inputSchema:{type:'object',properties:{assignmentId:{type:'string',format:'uuid'}},required:['assignmentId'],additionalProperties:false},
    execute:async(args,ctx)=>{
      const id=stringArg(args,'assignmentId');
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error('assignmentId must be a UUID.');
      const result=await ctx.db.query<Record<string,unknown>>(
        `SELECT a.*,c.review_status,c.id AS claim_id,v.surah_number,v.ayah_number,
          COALESCE((SELECT jsonb_agg(jsonb_build_object('sourceReferenceId',cs.source_reference_id,'supportType',cs.support_type,'note',cs.note)
            ORDER BY cs.source_reference_id,cs.support_type) FROM claim_sources cs WHERE cs.claim_id=c.id),'[]'::jsonb) AS sources
         FROM qke_theme_assignments a JOIN knowledge_claims c ON c.id=a.claim_id
         JOIN quran_verses v ON v.id=a.verse_id WHERE a.id=$1`,[id]);
      if(!result.rows[0]) throw new Error('Theme assignment not found.');
      return{text:'Quranic theme annotation record retrieved.',data:{assignment:result.rows[0]}};
    }
  },
  {
    name:'quran_get_theme_relation',
    title:'Get Quranic Theme Relation Record',
    titleAr:'تفاصيل علاقة موضوعية قرآنية',
    description:'Retrieve a single Quranic semantic relation, review status, and source provenance for editorial review.',
    domain:'themes',
    requiredScope:'themes:review',
    readOnly:true,
    inputSchema:{type:'object',properties:{relationId:{type:'string',format:'uuid'}},required:['relationId'],additionalProperties:false},
    execute:async(args,ctx)=>{
      const id=stringArg(args,'relationId');
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error('relationId must be a UUID.');
      const result=await ctx.db.query<Record<string,unknown>>(
        `SELECT r.*,c.review_status,
          COALESCE((SELECT jsonb_agg(jsonb_build_object('sourceReferenceId',cs.source_reference_id,'supportType',cs.support_type,'note',cs.note)
            ORDER BY cs.source_reference_id,cs.support_type) FROM claim_sources cs WHERE cs.claim_id=c.id),'[]'::jsonb) AS sources
         FROM qke_theme_relations r JOIN knowledge_claims c ON c.id=r.claim_id WHERE r.id=$1`,[id]);
      if(!result.rows[0]) throw new Error('Theme relation not found.');
      return{text:'Quranic theme relation record retrieved.',data:{relation:result.rows[0]}};
    }
  },

];

import { QURANIC_THEME_WRITE_TOOLS } from './tools-themes-write.js';

const QURANIC_THEME_EVENT_TOOLS: McpToolDefinition[] = [{
  name: 'quran_get_theme_events',
  title: 'Get Quranic Theme Audit Events',
  titleAr: 'سجل تدقيق الموضوع القرآني',
  description: 'Read append-only lifecycle events for a Quranic theme, including actor, request ID, and before/after snapshots.',
  domain: 'themes',
  requiredScope: 'themes:review',
  readOnly: true,
  inputSchema: { type: 'object', properties: {
    themeId: { type: 'string', format: 'uuid' },
    limit: { type: 'integer', minimum: 1, maximum: 500 }
  }, required: ['themeId'], additionalProperties: false },
  execute: async (args, ctx) => {
    const themeId = stringArg(args, 'themeId');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(themeId)) throw new Error('themeId must be a UUID.');
    const limit = boundedInt(args.limit, 100, 1, 500);
    const result = await ctx.db.query<Record<string, unknown>>(
      `SELECT id,event_type,actor_ref,request_id,before_state,after_state,created_at
       FROM qke_theme_node_events WHERE theme_id=$1
       UNION ALL
       SELECT e.id,e.event_type,e.actor_ref,e.request_id,NULL::jsonb,jsonb_build_object('note',e.note)||e.event_payload,e.created_at
       FROM qke_theme_assignment_events e JOIN qke_theme_assignments a ON a.id=e.assignment_id WHERE a.theme_id=$1
       UNION ALL
       SELECT id,event_type,actor_ref,request_id,before_state,after_state,created_at
       FROM qke_theme_editorial_events WHERE theme_id=$1
       ORDER BY created_at DESC,id DESC LIMIT $2`,
      [themeId, limit]
    );
    return { text: `Returned ${result.rows.length} Quranic theme audit events.`, data: { themeId, events: result.rows, total: result.rows.length } };
  }
}];

export const QURANIC_THEME_TOOLS: McpToolDefinition[] = [...QURANIC_THEME_TOOLS_READ, ...QURANIC_THEME_EVENT_TOOLS, ...QURANIC_THEME_WRITE_TOOLS];
