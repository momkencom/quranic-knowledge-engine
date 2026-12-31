import type { McpToolDefinition } from './types.js';

function textArg(args: Record<string, unknown>, key: string): string {
  return typeof args[key] === 'string' ? args[key].trim() : '';
}
function pageArgs(args: Record<string, unknown>) {
  const page = Math.min(10000, Math.max(1, Math.floor(Number(args.page) || 1)));
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(args.pageSize) || 25)));
  return { page, pageSize, offset: (page - 1) * pageSize };
}
function searchExpr(dbDriver: 'sqlite' | 'postgres', columns: string[], index: number): string {
  const op = dbDriver === 'postgres' ? 'ILIKE' : 'LIKE';
  const expr = columns.map((column) => `CAST(${column} AS TEXT) ${op} $${index}`);
  return `(${expr.join(' OR ')})`;
}
async function listRows(
  ctx: Parameters<McpToolDefinition['execute']>[1],
  table: string,
  columns: string[],
  search: string,
  page: number,
  pageSize: number,
  orderBy: string
) {
  const params: unknown[] = [];
  const where = search ? `WHERE ${searchExpr(ctx.db.driver, columns, 1)}` : '';
  if (search) params.push(`%${search.replace(/[%_\\\\]/g, '\\\\$&')}%`);
  const count = await ctx.db.query<{ total: number | string }>(`SELECT COUNT(*) AS total FROM ${table} ${where}`, params);
  const rows = await ctx.db.query<Record<string, unknown>>(
    `SELECT * FROM ${table} ${where} ORDER BY ${orderBy} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, (page - 1) * pageSize]
  );
  return { rows: rows.rows, total: Number(count.rows[0]?.total ?? 0), page, pageSize };
}

export const KNOWLEDGE_DOMAIN_TOOLS: McpToolDefinition[] = [
  {
    name: 'knowledge_sources_list', title: 'List Knowledge Sources', titleAr: 'قائمة مصادر المعرفة',
    description: 'Search and paginate bibliographic sources. Does not expose or modify imported source payloads.',
    domain: 'knowledge', requiredScope: 'search:read', readOnly: true,
    inputSchema: { type: 'object', properties: { search: { type: 'string' }, page: { type: 'integer', minimum: 1 }, pageSize: { type: 'integer', minimum: 1, maximum: 100 } } },
    execute: async (args, ctx) => {
      const p = pageArgs(args); const result = await listRows(ctx, 'sources', ['title','author_or_organization','source_type','source_url'], textArg(args,'search'), p.page,p.pageSize,'created_at DESC');
      return { text: `Found ${result.total} sources (page ${p.page}).`, data: result };
    }
  },
  {
    name: 'knowledge_claims_list', title: 'List Knowledge Claims', titleAr: 'قائمة الادعاءات المعرفية',
    description: 'Search knowledge claims by subject, predicate, claim kind, or review status.',
    domain: 'knowledge', requiredScope: 'search:read', readOnly: true,
    inputSchema: { type: 'object', properties: { search: { type: 'string' }, reviewStatus: { type: 'string', enum: ['draft','under_review','approved','rejected','superseded'] }, page: { type: 'integer', minimum: 1 }, pageSize: { type: 'integer', minimum: 1, maximum: 100 } } },
    execute: async (args, ctx) => {
      const p = pageArgs(args); const terms: string[] = []; const values: unknown[] = [];
      if (textArg(args,'search')) { values.push(`%${textArg(args,'search')}%`); terms.push(searchExpr(ctx.db.driver,['subject_type','predicate','claim_kind','methodology'],values.length)); }
      if (textArg(args,'reviewStatus')) { values.push(textArg(args,'reviewStatus')); terms.push(`review_status = $${values.length}`); }
      const where = terms.length ? `WHERE ${terms.join(' AND ')}` : '';
      const count = await ctx.db.query<{ total:number|string }>(`SELECT COUNT(*) AS total FROM knowledge_claims ${where}`,values);
      const rows = await ctx.db.query<Record<string,unknown>>(`SELECT id,subject_type,subject_id,predicate,object_type,object_id,object_value,claim_kind,methodology,confidence,review_status,valid_from,valid_to,created_at FROM knowledge_claims ${where} ORDER BY created_at DESC LIMIT $${values.length+1} OFFSET $${values.length+2}`,[...values,p.pageSize,p.offset]);
      return { text:`Found ${Number(count.rows[0]?.total??0)} claims (page ${p.page}).`, data:{rows:rows.rows,total:Number(count.rows[0]?.total??0),...p} };
    }
  },
  {
    name: 'knowledge_lexicon_search', title: 'Search Quranic Lexicon', titleAr: 'البحث في المعجم القرآني',
    description: 'Search roots, lemmas, and lexical entries. Results are stored scholarly records; no morphology is inferred.',
    domain: 'knowledge', requiredScope: 'search:read', readOnly: true,
    inputSchema: { type: 'object', properties: { search: { type: 'string' }, page: { type: 'integer', minimum: 1 }, pageSize: { type: 'integer', minimum: 1, maximum: 100 } }, required: ['search'] },
    execute: async (args, ctx) => {
      const term = textArg(args,'search'); if (!term) throw Object.assign(new Error('search is required.'),{status:400});
      const p = pageArgs(args); const pattern = `%${term}%`;
      const [roots,lemmas,entries] = await Promise.all([
        ctx.db.query<Record<string,unknown>>(`SELECT id,root_text,root_length,language,source_claim_id FROM roots WHERE ${searchExpr(ctx.db.driver,['root_text','language'],1)} ORDER BY root_text LIMIT $2 OFFSET $3`,[pattern,p.pageSize,p.offset]),
        ctx.db.query<Record<string,unknown>>(`SELECT id,lemma_text,language,gloss,source_claim_id FROM lemmas WHERE ${searchExpr(ctx.db.driver,['lemma_text','language'],1)} ORDER BY lemma_text LIMIT $2 OFFSET $3`,[pattern,p.pageSize,p.offset]),
        ctx.db.query<Record<string,unknown>>(`SELECT le.id,le.lemma_id,le.root_id,le.definition,le.source_claim_id,l.lemma_text,r.root_text FROM lexical_entries le LEFT JOIN lemmas l ON l.id=le.lemma_id LEFT JOIN roots r ON r.id=le.root_id WHERE ${searchExpr(ctx.db.driver,['le.definition','l.lemma_text','r.root_text'],1)} ORDER BY le.id LIMIT $2 OFFSET $3`,[pattern,p.pageSize,p.offset])
      ]);
      return { text:`Lexicon search returned ${roots.rows.length} roots, ${lemmas.rows.length} lemmas, and ${entries.rows.length} entries.`, data:{roots:roots.rows,lemmas:lemmas.rows,entries:entries.rows,page:p.page,pageSize:p.pageSize} };
    }
  },
  {
    name: 'knowledge_topics_list', title: 'List Knowledge Topics', titleAr: 'قائمة الموضوعات',
    description: 'List imported QUL Quranic topics with their thematic/ontology parent identifiers and publication status.',
    domain: 'knowledge', requiredScope: 'search:read', readOnly: true,
    inputSchema: { type: 'object', properties: { search: { type: 'string' }, status: { type: 'string', enum: ['draft','active','retired'] }, page: { type: 'integer', minimum: 1 }, pageSize: { type: 'integer', minimum: 1, maximum: 100 } } },
    execute: async (args,ctx) => {
      const p = pageArgs(args);
      const terms: string[] = [];
      const values: unknown[] = [];
      const search = textArg(args,'search');
      if (search) {
        values.push(`%${search.replace(/[%_\\\\]/g, '\\\\$&')}%`);
        terms.push(searchExpr(ctx.db.driver,['id','name_ar','name_en','description_clean'],values.length));
      }
      const status = textArg(args,'status');
      const dbStatus = status === 'active' ? 'published' : status === 'retired' ? 'archived' : status;
      if (dbStatus) {
        values.push(dbStatus);
        terms.push(`status = $${values.length}`);
      }
      const where = terms.length ? `WHERE ${terms.join(' AND ')}` : '';
      const count = await ctx.db.query<{total:number|string}>(`SELECT COUNT(*) AS total FROM qke_topics ${where}`,values);
      const rows = await ctx.db.query<Record<string,unknown>>(
        `SELECT id,
          COALESCE(CAST(thematic_parent_id AS TEXT),CAST(parent_id AS TEXT),CAST(ontology_parent_id AS TEXT)) AS parent_id,
          COALESCE(CAST(topic_id AS TEXT),id) AS slug,
          name_ar,name_en,description_clean AS description,
          CASE status WHEN 'published' THEN 'active' WHEN 'archived' THEN 'retired' ELSE 'draft' END AS status,
          is_thematic,is_ontology
         FROM qke_topics ${where}
         ORDER BY name_en,name_ar
         LIMIT $${values.length+1} OFFSET $${values.length+2}`,
        [...values,p.pageSize,p.offset]
      );
      return {text:`Found ${Number(count.rows[0]?.total??0)} Quranic topics (page ${p.page}).`,data:{rows:rows.rows,total:Number(count.rows[0]?.total??0),...p}};
    }
  },
  {
    name: 'knowledge_entities_search', title: 'Search Knowledge Entities', titleAr: 'البحث في الكيانات',
    description: 'Search entities by canonical name or description, optionally filtering by authority status.',
    domain: 'knowledge', requiredScope: 'search:read', readOnly: true,
    inputSchema: { type: 'object', properties: { search: { type: 'string' }, authorityStatus: { type: 'string', enum: ['proposed','reviewed','approved','disputed','retired'] }, page: { type: 'integer', minimum: 1 }, pageSize: { type: 'integer', minimum: 1, maximum: 100 } } },
    execute: async(args,ctx)=>{
      const p=pageArgs(args);const terms:string[]=[];const values:unknown[]=[];
      if(textArg(args,'search')){values.push(`%${textArg(args,'search')}%`);terms.push(searchExpr(ctx.db.driver,['canonical_name','description'],values.length));}
      if(textArg(args,'authorityStatus')){values.push(textArg(args,'authorityStatus'));terms.push(`authority_status = $${values.length}`);}
      const where=terms.length?`WHERE ${terms.join(' AND ')}`:'';
      const count=await ctx.db.query<{total:number|string}>(`SELECT COUNT(*) AS total FROM entities ${where}`,values);
      const rows=await ctx.db.query<Record<string,unknown>>(`SELECT id,entity_type_id,canonical_name,description,authority_status FROM entities ${where} ORDER BY canonical_name LIMIT $${values.length+1} OFFSET $${values.length+2}`,[...values,p.pageSize,p.offset]);
      return {text:`Found ${Number(count.rows[0]?.total??0)} entities (page ${p.page}).`,data:{rows:rows.rows,total:Number(count.rows[0]?.total??0),...p}};
    }
  },
  {
    name: 'knowledge_chronology_list', title: 'List Chronology Schemes', titleAr: 'قائمة مخططات التسلسل الزمني',
    description: 'List chronology schemes and their sourced surah-order claims.',
    domain: 'knowledge', requiredScope: 'search:read', readOnly: true,
    inputSchema: { type:'object',properties:{schemeId:{type:'string'},page:{type:'integer',minimum:1},pageSize:{type:'integer',minimum:1,maximum:100}} },
    execute: async(args,ctx)=>{
      const p=pageArgs(args);const scheme=textArg(args,'schemeId');
      const where=scheme?'WHERE cs.id = $1':'';const params:unknown[]=scheme?[scheme]:[];
      const rows=await ctx.db.query<Record<string,unknown>>(`SELECT cs.id AS scheme_id,cs.scheme_key,cs.title,cs.description,cc.id AS chronology_claim_id,cc.surah_number,cc.claimed_order,cc.claim_id,cc.note FROM chronology_schemes cs LEFT JOIN chronology_claims cc ON cc.scheme_id=cs.id ${where} ORDER BY cs.scheme_key,cc.claimed_order LIMIT $${params.length+1} OFFSET $${params.length+2}`,[...params,p.pageSize,p.offset]);
      return {text:`Returned ${rows.rows.length} chronology rows.`,data:{rows:rows.rows,...p}};
    }
  },
  {
    name: 'knowledge_reports_list', title: 'List Knowledge Reports', titleAr: 'قائمة التقارير العلمية',
    description: 'List research reports with source references and linked verse coordinates.',
    domain: 'knowledge', requiredScope: 'search:read', readOnly: true,
    inputSchema: { type:'object',properties:{reportType:{type:'string'},page:{type:'integer',minimum:1},pageSize:{type:'integer',minimum:1,maximum:100}} },
    execute: async(args,ctx)=>{
      const p=pageArgs(args);const type=textArg(args,'reportType');const where=type?'WHERE r.report_type = $1':'';
      const params:unknown[]=type?[type]:[];
      const rows=await ctx.db.query<Record<string,unknown>>(`SELECT r.id,r.report_type,r.report_text,r.source_reference_id,r.metadata,COUNT(rvl.verse_id) AS linked_verses FROM reports r LEFT JOIN report_verse_links rvl ON rvl.report_id=r.id ${where} GROUP BY r.id ORDER BY r.id LIMIT $${params.length+1} OFFSET $${params.length+2}`,[...params,p.pageSize,p.offset]);
      return {text:`Returned ${rows.rows.length} reports.`,data:{rows:rows.rows,...p}};
    }
  }
];
