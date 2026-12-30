import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, Inject } from '@nestjs/common';
import type { QkeDatabase } from '@qke/database';
import { DATABASE } from '../database/database.token.js';
import type { AuthenticatedReviewer } from '../auth/auth.service.js';
import { validateCreateThemeInput, validateThemeAssignmentInput, validateThemePatchInput } from './themes.validation.js';
import { createThemeDraft, updateThemeDraft, createThemeLabel, createThemeAssignment, createThemeRelation, updateThemeRelation, updateThemeAssignment, supersedeThemeAssignment, updateThemeLabel, deleteThemeLabel, submitThemeRelation, approveThemeRelation, rejectThemeRelation, supersedeThemeRelation, submitThemeAssignment, approveThemeAssignment, rejectThemeAssignment, submitTheme as submitThemeShared, approveTheme as approveThemeShared, retireTheme as retireThemeShared } from '@qke/shared/theme-lifecycle';

type ThemeActor = AuthenticatedReviewer & { requestId?: string | undefined };

@Injectable()
export class ThemesService {
  constructor(@Inject(DATABASE) private readonly database: QkeDatabase) {}

  async listThemeEvents(id: string, limit = 100) {
    const theme = await this.database.query('SELECT id FROM qke_theme_nodes WHERE id=$1', [id]);
    if (!theme.rows[0]) throw new NotFoundException('Theme not found.');
    const boundedLimit = Number.isInteger(limit) ? Math.min(500, Math.max(1, limit)) : 100;
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT id,event_type,actor_ref,request_id,before_state,after_state,created_at
       FROM qke_theme_node_events WHERE theme_id=$1
       UNION ALL
       SELECT e.id,e.event_type,e.actor_ref,e.request_id,NULL::jsonb,
              jsonb_build_object('note',e.note) || e.event_payload,e.created_at
       FROM qke_theme_assignment_events e
       JOIN qke_theme_assignments a ON a.id=e.assignment_id
       WHERE a.theme_id=$1
       UNION ALL
       SELECT id,event_type,actor_ref,request_id,before_state,after_state,created_at
       FROM qke_theme_editorial_events WHERE theme_id=$1
       ORDER BY created_at DESC,id DESC LIMIT $2`,
      [id, boundedLimit]
    );
    return { events: result.rows, total: result.rows.length };
  }

  async adminList(status?: string) {
    const allowed = new Set(['draft','under_review','published','retired']);
    const selected = status && allowed.has(status) ? status : null;
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT n.id,n.parent_id,n.slug,n.node_kind,n.definition,n.scope_note,n.sort_order,n.status,
              n.created_by,n.updated_by,n.created_at,n.updated_at,
              COALESCE((SELECT jsonb_agg(jsonb_build_object(
                'id',l.id,'locale',l.locale,'label',l.label,'labelType',l.label_type
              ) ORDER BY l.locale,l.label_type) FROM qke_theme_labels l WHERE l.theme_id=n.id),'[]'::jsonb) AS labels
       FROM qke_theme_nodes n
       WHERE ($1::text IS NULL OR n.status=$1)
       ORDER BY n.parent_id NULLS FIRST,n.sort_order,n.slug
       LIMIT 500`,
      [selected]
    );
    return { themes: result.rows, total: result.rows.length };
  }

  async tree() {
    const result = await this.database.query<Record<string, unknown>>(
      `WITH RECURSIVE published_tree AS (
         SELECT n.id,n.parent_id,n.slug,n.node_kind,n.definition,n.scope_note,n.sort_order,n.status,0 AS depth
         FROM qke_theme_nodes n WHERE n.parent_id IS NULL AND n.status='published'
         UNION ALL
         SELECT child.id,child.parent_id,child.slug,child.node_kind,child.definition,child.scope_note,
                child.sort_order,child.status,parent.depth+1
         FROM qke_theme_nodes child JOIN published_tree parent ON child.parent_id=parent.id
         WHERE child.status='published'
       )
       SELECT t.*,
         COALESCE((SELECT jsonb_agg(jsonb_build_object('locale',l.locale,'label',l.label,'labelType',l.label_type)
           ORDER BY l.locale,l.label_type) FROM qke_theme_labels l WHERE l.theme_id=t.id),'[]'::jsonb) AS labels
       FROM published_tree t ORDER BY t.depth,t.sort_order,t.slug`
    );
    return { themes: result.rows };
  }

  async get(id: string) {
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT n.*,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('locale',l.locale,'label',l.label,'labelType',l.label_type)
          ORDER BY l.locale,l.label_type) FROM qke_theme_labels l WHERE l.theme_id=n.id),'[]'::jsonb) AS labels
       FROM qke_theme_nodes n WHERE n.id=$1 AND n.status='published' LIMIT 1`, [id]
    );
    if (!result.rows[0]) throw new NotFoundException('Published theme not found.');
    return { theme: result.rows[0] };
  }

  async create(input: unknown, actor: ThemeActor) {
    let value;
    try { value = validateCreateThemeInput(input); } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid theme input.');
    }
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await this.setRequestContext(client, actor.requestId, actor.id);
      const result = await createThemeDraft(client, value, actor.id);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (['23505','ERR_SQLITE_CONSTRAINT_UNIQUE','SQLITE_CONSTRAINT_UNIQUE'].includes(String((error as { code?: string }).code))) throw new ConflictException('Theme slug or preferred label already exists.');
      if (error instanceof Error && error.message === 'Parent theme not found.') throw new NotFoundException(error.message);
      throw error;
    } finally { client.release(); }
  }

  async updateDraft(id: string, input: unknown, actor: ThemeActor) {
    let patch;
    try { patch=validateThemePatchInput(input); }
    catch(error) { throw new BadRequestException(error instanceof Error?error.message:'Invalid theme patch.'); }
    try {
      const theme=await this.runThemeLifecycle(db=>updateThemeDraft(db,id,patch,actor.id),actor.requestId, actor.id);
      return {theme};
    } catch(error) { throw this.mapThemeError(error); }
  }

  async addLabel(themeId: string, input: unknown, actor: ThemeActor) {
    const body=input as Record<string,unknown>;
    if(!body||typeof body!=='object'||Array.isArray(body)) throw new BadRequestException('Request body must be an object.');
    const locale=typeof body.locale==='string'?body.locale.trim().toLowerCase():'';
    const label=typeof body.label==='string'?body.label.trim():'';
    const labelType=typeof body.labelType==='string'?body.labelType:'alternate';
    if(!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(locale)||!label||label.length>240||
      !['preferred','alternate','transliteration','keyword'].includes(labelType)) throw new BadRequestException('Invalid localized label.');
    try {
      const result=await this.runThemeLifecycle(db=>createThemeLabel(db,themeId,{
        locale,label,labelType:labelType as 'preferred'|'alternate'|'transliteration'|'keyword'
      },actor.id),actor.requestId,actor.id);
      return {label:result};
    } catch(error) { throw this.mapThemeError(error); }
  }

  async addRelation(themeId: string, input: unknown, actor: ThemeActor) {
    const body=input as Record<string,unknown>;
    if(!body||typeof body!=='object'||Array.isArray(body)) throw new BadRequestException('Request body must be an object.');
    const objectThemeId=typeof body.objectThemeId==='string'?body.objectThemeId.trim():'';
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(objectThemeId)) throw new BadRequestException('objectThemeId must be a UUID.');
    const relationType=typeof body.relationType==='string'?body.relationType:'';
    const evidenceNote=typeof body.evidenceNote==='string'?body.evidenceNote.trim():'';
    if(!Array.isArray(body.sources)) throw new BadRequestException('At least one supporting source is required for a semantic relation.');
    const sources=body.sources.map(raw=>{
      if(!raw||typeof raw!=='object'||Array.isArray(raw)) throw new BadRequestException('Invalid source reference.');
      const item=raw as Record<string,unknown>;
      const sourceReferenceId=typeof item.sourceReferenceId==='string'?item.sourceReferenceId.trim():'';
      const supportType=typeof item.supportType==='string'?item.supportType:'supports';
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sourceReferenceId)||
        !['supports','contradicts','contextualizes','quotes'].includes(supportType)) throw new BadRequestException('Invalid source reference.');
      return {sourceReferenceId,supportType,note:typeof item.note==='string'?item.note.trim().slice(0,2000):null};
    });
    try {
      return await this.runThemeLifecycle(db=>createThemeRelation(db,{
        subjectThemeId:themeId,objectThemeId,relationType,evidenceNote,sources
      },actor.id),actor.requestId, actor.id);
    } catch(error) { throw this.mapThemeError(error); }
  }

  async updateRelation(id: string, input: unknown, actor: ThemeActor) {
    const body=input as Record<string,unknown>;
    if(!body||typeof body!=='object'||Array.isArray(body)) throw new BadRequestException('Request body must be an object.');
    const objectThemeId=typeof body.objectThemeId==='string'?body.objectThemeId.trim():'';
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(objectThemeId)) throw new BadRequestException('objectThemeId must be a UUID.');
    const relationType=typeof body.relationType==='string'?body.relationType:'';
    const evidenceNote=typeof body.evidenceNote==='string'?body.evidenceNote.trim():'';
    if(!Array.isArray(body.sources)||body.sources.length===0||body.sources.length>20) throw new BadRequestException('At least one supporting source is required.');
    const sources=body.sources.map(raw=>{
      if(!raw||typeof raw!=='object'||Array.isArray(raw)) throw new BadRequestException('Invalid source reference.');
      const item=raw as Record<string,unknown>;
      const sourceReferenceId=typeof item.sourceReferenceId==='string'?item.sourceReferenceId.trim():'';
      const supportType=typeof item.supportType==='string'?item.supportType:'supports';
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sourceReferenceId)||
        !['supports','contradicts','contextualizes','quotes'].includes(supportType)) throw new BadRequestException('Invalid source reference.');
      return {sourceReferenceId,supportType,note:typeof item.note==='string'?item.note.trim().slice(0,2000):null};
    });
    try { return await this.runThemeLifecycle(db=>updateThemeRelation(db,id,{objectThemeId,relationType,evidenceNote,sources},actor.id),actor.requestId, actor.id); }
    catch(error) { throw this.mapThemeError(error); }
  }

  private async setRequestContext(client: import('@qke/shared/theme-lifecycle').ThemeSqlClient, requestId?: string, actorId?: string) {
    const id = requestId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
      ? requestId : randomUUID();
    await client.query("SELECT set_config('qke.request_id',$1,true),set_config('qke.actor_ref',$2,true)",[id, actorId ?? 'qke-api']);
    return id;
  }

  private async runThemeLifecycle<T>(work: (client: import('@qke/shared/theme-lifecycle').ThemeSqlClient) => Promise<T>, requestId?: string, actorId?: string): Promise<T> {
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await this.setRequestContext(client, requestId, actorId);
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error instanceof HttpException) throw error;
      const message = error instanceof Error ? error.message : 'Theme lifecycle operation failed.';
      if (message.toLowerCase().includes('not found')) throw new NotFoundException(message);
      if (message.toLowerCase().includes('independent review') || message.toLowerCase().includes('cannot approve') || message.toLowerCase().includes('cannot reject') || message.toLowerCase().includes('cannot supersede')) throw new ConflictException(message);
      if (message.toLowerCase().includes('required') || message.toLowerCase().includes('invalid') || message.toLowerCase().includes('exceeds')) throw new BadRequestException(message);
      throw new ConflictException(message);
    } finally { client.release(); }
  }

  async retireTheme(id: string, actor: ThemeActor) {
    if (!actor.permissions.includes('qke.themes.admin')) throw new ForbiddenException('Missing qke.themes.admin permission.');
    return { theme: await this.runThemeLifecycle(client => retireThemeShared(client, id, actor.id), actor.requestId, actor.id) };
  }

  async submit(id: string, actor: ThemeActor) {
    return { theme: await this.runThemeLifecycle(client => submitThemeShared(client, id, actor.id), actor.requestId, actor.id) };
  }

  async approveTheme(id: string, actor: ThemeActor) {
    if (!actor.permissions.includes('qke.themes.review')) throw new ForbiddenException('Missing qke.themes.review permission.');
    return { theme: await this.runThemeLifecycle(client => approveThemeShared(client, id, actor.id), actor.requestId, actor.id) };
  }

  async createAssignment(input: unknown, actor: ThemeActor) {
    let value;
    try { value = validateThemeAssignmentInput(input); } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid annotation input.');
    }
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await this.setRequestContext(client, actor.requestId, actor.id);
      const result = await createThemeAssignment(client,value,actor.id);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      const message = error instanceof Error ? error.message : 'Unable to create theme annotation.';
      if (message.includes('not found')) throw new NotFoundException(message);
      if (message.includes('exceeds')) throw new BadRequestException(message);
      if (message.includes('overlapping')) throw new ConflictException(message);
      throw error;
    } finally { client.release(); }
  }
  async submitAssignment(id: string, actor: ThemeActor) {
    return this.runThemeLifecycle(client => submitThemeAssignment(client,id,actor.id), actor.requestId, actor.id);
  }


  async updateLabel(themeId: string, labelId: string, input: unknown, actor: ThemeActor) {
    const body=input as Record<string,unknown>;
    if(!body||typeof body!=='object'||Array.isArray(body)) throw new BadRequestException('Request body must be an object.');
    const locale=typeof body.locale==='string'?body.locale.trim().toLowerCase():'';
    const label=typeof body.label==='string'?body.label.trim():'';
    const labelType=typeof body.labelType==='string'?body.labelType:'';
    if(!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(locale)||!label||label.length>240||
      !['preferred','alternate','transliteration','keyword'].includes(labelType)) throw new BadRequestException('Invalid localized label.');
    try {
      const result=await this.runThemeLifecycle(db=>updateThemeLabel(db,themeId,labelId,{locale,label,labelType:labelType as 'preferred'|'alternate'|'transliteration'|'keyword'},actor.id),actor.requestId, actor.id);
      return {label:result};
    } catch(error) { throw this.mapThemeError(error); }
  }

  async deleteLabel(themeId: string, labelId: string, actor: ThemeActor) {
    try {
      return await this.runThemeLifecycle(db=>deleteThemeLabel(db,themeId,labelId,actor.id),actor.requestId, actor.id);
    } catch(error) { throw this.mapThemeError(error); }
  }


  async adminGetTheme(id:string) {
    const result=await this.database.query<Record<string,unknown>>(
      `SELECT n.*,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id',l.id,'locale',l.locale,'label',l.label,'labelType',l.label_type)
          ORDER BY l.locale,l.label_type) FROM qke_theme_labels l WHERE l.theme_id=n.id),'[]'::jsonb) AS labels
       FROM qke_theme_nodes n WHERE n.id=$1`,[id]);
    if(!result.rows[0]) throw new NotFoundException('Theme not found.');
    return {theme:result.rows[0]};
  }

  async getAssignment(id:string) {
    const result=await this.database.query<Record<string,unknown>>(
      `SELECT a.*,c.review_status,c.id AS claim_id,v.surah_number,v.ayah_number,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('sourceReferenceId',cs.source_reference_id,'supportType',cs.support_type,'note',cs.note)
          ORDER BY cs.source_reference_id,cs.support_type) FROM claim_sources cs WHERE cs.claim_id=c.id),'[]'::jsonb) AS sources
       FROM qke_theme_assignments a JOIN knowledge_claims c ON c.id=a.claim_id
       JOIN quran_verses v ON v.id=a.verse_id WHERE a.id=$1`,[id]);
    if(!result.rows[0]) throw new NotFoundException('Theme assignment not found.');
    return {assignment:result.rows[0]};
  }

  async getThemeRelation(id:string) {
    const result=await this.database.query<Record<string,unknown>>(
      `SELECT r.*,c.review_status,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('sourceReferenceId',cs.source_reference_id,'supportType',cs.support_type,'note',cs.note)
          ORDER BY cs.source_reference_id,cs.support_type) FROM claim_sources cs WHERE cs.claim_id=c.id),'[]'::jsonb) AS sources
       FROM qke_theme_relations r JOIN knowledge_claims c ON c.id=r.claim_id WHERE r.id=$1`,[id]);
    if(!result.rows[0]) throw new NotFoundException('Theme relation not found.');
    return {relation:result.rows[0]};
  }

  async listPublishedThemeRelations(themeId:string) {
    const result=await this.database.query<Record<string,unknown>>(
      `SELECT r.id,r.subject_theme_id,r.relation_type,r.object_theme_id,r.evidence_note,
        sn.slug AS subject_slug,onode.slug AS object_slug
       FROM qke_theme_relations r
       JOIN knowledge_claims c ON c.id=r.claim_id AND c.review_status='approved'
       JOIN qke_theme_nodes sn ON sn.id=r.subject_theme_id AND sn.status='published'
       JOIN qke_theme_nodes onode ON onode.id=r.object_theme_id AND onode.status='published'
       WHERE r.subject_theme_id=$1 OR r.object_theme_id=$1
       ORDER BY r.relation_type,r.id`,[themeId]);
    return {relations:result.rows,total:result.rows.length};
  }

  async listThemeRelations(themeId: string) {
    const result=await this.database.query<Record<string,unknown>>(
      `SELECT r.id,r.subject_theme_id,r.relation_type,r.object_theme_id,r.evidence_note,r.claim_id,
              c.review_status,r.created_at,
              COALESCE((SELECT count(*)::int FROM claim_sources cs WHERE cs.claim_id=r.claim_id),0) AS source_count,
              COALESCE((SELECT jsonb_agg(jsonb_build_object('sourceReferenceId',cs.source_reference_id,'supportType',cs.support_type,'note',cs.note)
                ORDER BY cs.source_reference_id,cs.support_type) FROM claim_sources cs WHERE cs.claim_id=r.claim_id),'[]'::jsonb) AS sources
       FROM qke_theme_relations r JOIN knowledge_claims c ON c.id=r.claim_id
       WHERE r.subject_theme_id=$1 OR r.object_theme_id=$1
       ORDER BY r.created_at DESC,r.id`,[themeId]
    );
    return {relations:result.rows,total:result.rows.length};
  }


  async submitRelation(id: string, actor: ThemeActor) {
    try { return await this.runThemeLifecycle(db=>submitThemeRelation(db,id,actor.id),actor.requestId,actor.id); }
    catch(error) { throw this.mapThemeError(error); }
  }

  async approveRelation(id: string, actor: ThemeActor) {
    if(!actor.permissions.includes('qke.themes.review')) throw new ForbiddenException('Missing qke.themes.review permission.');
    try { return await this.runThemeLifecycle(db=>approveThemeRelation(db,id,actor.id,actor.displayName),actor.requestId,actor.id); }
    catch(error) { throw this.mapThemeError(error); }
  }

  async rejectRelation(id: string, input: unknown, actor: ThemeActor) {
    const body=input as Record<string,unknown>;
    const rationale=body&&typeof body.rationale==='string'?body.rationale.trim():'';
    if(!rationale||rationale.length>8000) throw new BadRequestException('A rejection rationale is required.');
    try { return await this.runThemeLifecycle(db=>rejectThemeRelation(db,id,actor.id,actor.displayName,rationale),actor.requestId,actor.id); }
    catch(error) { throw this.mapThemeError(error); }
  }

  async supersedeRelation(id: string, rationaleInput: unknown, actor: ThemeActor) {
    const body=rationaleInput as Record<string,unknown>;
    const rationale=body&&typeof body.rationale==='string'?body.rationale.trim():'';
    if(!rationale||rationale.length>8000) throw new BadRequestException('A supersede rationale is required.');
    try {
      return await this.runThemeLifecycle(db=>supersedeThemeRelation(db,id,actor.id,rationale),actor.requestId, actor.id);
    } catch(error) { throw this.mapThemeError(error); }
  }

  async updateAssignment(id: string, input: unknown, actor: ThemeActor) {
    let value;
    try { value=validateThemeAssignmentInput(input); }
    catch(error) { throw new BadRequestException(error instanceof Error?error.message:'Invalid annotation input.'); }
    try {
      return await this.runThemeLifecycle(db=>updateThemeAssignment(db,id,value,actor.id),actor.requestId, actor.id);
    } catch(error) { throw this.mapThemeError(error); }
  }

  async supersedeAssignment(id: string, rationaleInput: unknown, actor: ThemeActor) {
    const body=rationaleInput as Record<string,unknown>;
    const rationale=body&&typeof body.rationale==='string'?body.rationale.trim():'';
    if(!rationale||rationale.length>8000) throw new BadRequestException('A supersede rationale is required.');
    try {
      return await this.runThemeLifecycle(db=>supersedeThemeAssignment(db,id,actor.id,rationale),actor.requestId, actor.id);
    } catch(error) { throw this.mapThemeError(error); }
  }

  private mapThemeError(error: unknown): Error {
    if (error instanceof HttpException) return error;
    const message=error instanceof Error?error.message:'Theme operation failed.';
    if(message.includes('not found')) return new NotFoundException(message);
    if(message.includes('required')||message.includes('exceeds')||message.includes('Invalid')) return new BadRequestException(message);
    return new ConflictException(message);
  }

  async adminListAssignments(status?: string) {
    const allowed = new Set(['draft','under_review','approved','rejected','superseded']);
    const selected = status && allowed.has(status) ? status : null;
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT a.id,a.theme_id,a.verse_id,a.span_start_word,a.span_end_word,a.assertion_kind,
              a.evidence_note,a.annotation_method,a.confidence,a.created_by,a.created_at,
              c.review_status,c.id AS claim_id,v.surah_number,v.ayah_number,
              n.slug,n.status AS theme_status,
              COALESCE((SELECT l.label FROM qke_theme_labels l WHERE l.theme_id=n.id
                AND l.locale='ar' AND l.label_type='preferred' LIMIT 1),n.slug) AS theme_label,
              (SELECT count(*)::int FROM claim_sources cs
                WHERE cs.claim_id=c.id AND cs.support_type IN ('supports','quotes')) AS supporting_sources,
              COALESCE((SELECT jsonb_agg(jsonb_build_object('sourceReferenceId',cs.source_reference_id,'supportType',cs.support_type,'note',cs.note)
                ORDER BY cs.source_reference_id,cs.support_type) FROM claim_sources cs WHERE cs.claim_id=c.id),'[]'::jsonb) AS sources
       FROM qke_theme_assignments a
       JOIN knowledge_claims c ON c.id=a.claim_id
       JOIN quran_verses v ON v.id=a.verse_id
       JOIN qke_theme_nodes n ON n.id=a.theme_id
       WHERE ($1::text IS NULL OR c.review_status=$1)
       ORDER BY CASE c.review_status WHEN 'under_review' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
                a.created_at DESC
       LIMIT 500`,
      [selected]
    );
    return { assignments: result.rows, total: result.rows.length };
  }

  async listSourceReferences(search = '') {
    const term = search.trim();
    const sql = this.database.driver === 'sqlite'
      ? `SELECT sr.id,s.title,NULL AS author_or_organization,s.source_url,s.license_identifier,
                NULL AS volume,NULL AS page,sr.chapter,sr.section,sr.locator,NULL AS quotation
         FROM source_references sr JOIN sources s ON s.id=sr.source_id
         WHERE ($1 = '' OR LOWER(s.title) LIKE '%' || LOWER($1) || '%'
            OR LOWER(COALESCE(sr.locator,'')) LIKE '%' || LOWER($1) || '%')
         ORDER BY s.title,sr.chapter,sr.section LIMIT 200`
      : `SELECT sr.id,s.title,s.author_or_organization,s.source_url,s.license_identifier,
                sr.volume,sr.page,sr.chapter,sr.section,sr.locator,sr.quotation
         FROM source_references sr JOIN sources s ON s.id=sr.source_id
         WHERE ($1::text = '' OR LOWER(s.title) LIKE '%' || LOWER($1) || '%'
            OR LOWER(COALESCE(sr.locator,'')) LIKE '%' || LOWER($1) || '%'
            OR LOWER(COALESCE(sr.quotation,'')) LIKE '%' || LOWER($1) || '%')
         ORDER BY s.title,sr.volume NULLS FIRST,sr.page NULLS FIRST LIMIT 200`;
    const result = await this.database.query<Record<string, unknown>>(sql, [term]);
    return { sourceReferences: result.rows, total: result.rows.length };
  }

  async listThemeVerses(themeId: string, limit = 50, offset = 0) {
    const safeLimit = Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.floor(limit))) : 50;
    const safeOffset = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0;
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT v.surah_number,v.ayah_number,a.span_start_word,a.span_end_word,a.assertion_kind,
              a.evidence_note,a.confidence,c.id AS claim_id
       FROM qke_theme_assignments a JOIN quran_verses v ON v.id=a.verse_id
       JOIN knowledge_claims c ON c.id=a.claim_id
       JOIN qke_theme_nodes t ON t.id=a.theme_id
       WHERE a.theme_id=$1 AND c.review_status='approved' AND t.status='published'
       ORDER BY v.surah_number,v.ayah_number,a.span_start_word NULLS FIRST
       LIMIT $2 OFFSET $3`, [themeId,safeLimit,safeOffset]
    );
    return { assignments: result.rows, limit: safeLimit, offset: safeOffset };
  }

  async listVerseThemes(surahNumber: number, ayahNumber: number, locale = 'ar') {
    if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
      throw new BadRequestException('surah must be an integer between 1 and 114.');
    }
    if (!Number.isInteger(ayahNumber) || ayahNumber < 1 || ayahNumber > 286) {
      throw new BadRequestException('ayah must be a positive integer within the Quranic verse range.');
    }
    const normalizedLocale = locale.trim().toLowerCase();
    if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(normalizedLocale)) {
      throw new BadRequestException('locale is invalid.');
    }
    const verse = await this.database.query<{ id: string }>(
      'SELECT id FROM quran_verses WHERE surah_number=$1 AND ayah_number=$2',
      [surahNumber, ayahNumber]
    );
    if (!verse.rows[0]) throw new NotFoundException('Canonical Quran verse not found.');
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT v.surah_number,v.ayah_number,n.id AS theme_id,n.parent_id,n.slug,n.node_kind,
              l.label,l.locale,a.span_start_word,a.span_end_word,a.assertion_kind,
              a.evidence_note,a.annotation_method,a.confidence
       FROM quran_verses v
       JOIN qke_theme_assignments a ON a.verse_id=v.id
       JOIN qke_theme_nodes n ON n.id=a.theme_id AND n.status='published'
       JOIN knowledge_claims c ON c.id=a.claim_id AND c.review_status='approved'
       LEFT JOIN qke_theme_labels l ON l.theme_id=n.id AND l.locale=$2 AND l.label_type='preferred'
       WHERE v.id=$1
       ORDER BY n.slug,a.span_start_word NULLS FIRST`,
      [verse.rows[0].id, normalizedLocale]
    );
    return { surahNumber, ayahNumber, annotations: result.rows, total: result.rows.length };
  }

  async rejectAssignment(id: string, actor: ThemeActor, rationaleInput: unknown) {
    const body = rationaleInput as Record<string, unknown>;
    const rationale = body && typeof body.rationale === 'string' ? body.rationale.trim() : '';
    if (!rationale || rationale.length > 8000) throw new BadRequestException('A rejection rationale is required.');
    return this.runThemeLifecycle(client => rejectThemeAssignment(client,id,actor.id,actor.displayName,rationale), actor.requestId, actor.id);
  }

  async approveAssignment(id: string, actor: ThemeActor) {
    return this.runThemeLifecycle(client => approveThemeAssignment(client,id,actor.id,actor.displayName), actor.requestId, actor.id);
  }
}
