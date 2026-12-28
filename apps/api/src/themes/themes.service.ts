import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Inject } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { DATABASE } from '../database/database.token.js';
import type { AuthenticatedReviewer } from '../auth/auth.service.js';
import { validateCreateThemeInput, validateThemeAssignmentInput } from './themes.validation.js';

@Injectable()
export class ThemesService {
  constructor(@Inject(DATABASE) private readonly database: PostgresDatabase) {}

  async listThemeEvents(id: string, limit = 100) {
    const theme = await this.database.query('SELECT id FROM qke_theme_nodes WHERE id=$1', [id]);
    if (!theme.rows[0]) throw new NotFoundException('Theme not found.');
    const boundedLimit = Number.isInteger(limit) ? Math.min(500, Math.max(1, limit)) : 100;
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT id,event_type,actor_ref,request_id,before_state,after_state,created_at
       FROM qke_theme_node_events WHERE theme_id=$1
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

  async create(input: unknown, actor: AuthenticatedReviewer) {
    let value;
    try { value = validateCreateThemeInput(input); } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid theme input.');
    }
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      if (value.parentId) {
        const parent = await client.query<{ id: string }>(
          `SELECT id FROM qke_theme_nodes WHERE id=$1 AND status IN ('draft','under_review','published') FOR UPDATE`,
          [value.parentId]
        );
        if (!parent.rows[0]) throw new NotFoundException('Parent theme not found.');
      }
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO qke_theme_nodes(parent_id,slug,node_kind,definition,scope_note,sort_order,created_by,updated_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$7) RETURNING id`,
        [value.parentId,value.slug,value.nodeKind,value.definition,value.scopeNote,value.sortOrder,actor.id]
      );
      const id = inserted.rows[0]!.id;
      for (const label of value.labels) {
        await client.query(
          `INSERT INTO qke_theme_labels(theme_id,locale,label,normalized_label,label_type)
           VALUES($1,$2,$3,$4,$5)`,
          [id,label.locale,label.label,label.normalizedLabel,label.labelType]
        );
      }
      await client.query('COMMIT');
      return { id, status: 'draft' };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if ((error as { code?: string }).code === '23505') throw new ConflictException('Theme slug or preferred label already exists.');
      throw error;
    } finally { client.release(); }
  }

  async updateDraft(id: string, input: unknown, actor: AuthenticatedReviewer) {
    const body = input as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Request body must be an object.');
    const fields: string[] = [];
    const values: unknown[] = [];
    const add = (column: string, value: unknown) => { values.push(value); fields.push(`${column}=$${values.length}`); };
    if (body.slug !== undefined) { const slug=String(body.slug).trim().toLowerCase(); if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length>120) throw new BadRequestException('slug is invalid.'); add('slug',slug); }
    if (body.nodeKind !== undefined) { const kind=String(body.nodeKind); if (!['domain','category','theme','concept','other'].includes(kind)) throw new BadRequestException('nodeKind is invalid.'); add('node_kind',kind); }
    if (body.definition !== undefined) add('definition', body.definition === null ? null : String(body.definition).trim());
    if (body.scopeNote !== undefined) add('scope_note', body.scopeNote === null ? null : String(body.scopeNote).trim());
    if (body.sortOrder !== undefined) {
      const n = Number(body.sortOrder);
      if (!Number.isInteger(n) || n < 0 || n > 1000000) throw new BadRequestException('sortOrder is invalid.');
      add('sort_order', n);
    }
    if (body.parentId !== undefined) {
      const parentId = body.parentId === null || body.parentId === '' ? null : String(body.parentId);
      if (parentId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parentId)) throw new BadRequestException('parentId must be a UUID.');
      if (parentId === id) throw new BadRequestException('A theme cannot be its own parent.');
      add('parent_id', parentId);
    }
    if (!fields.length) throw new BadRequestException('No editable fields supplied.');
    values.push(actor.id,id);
    const result = await this.database.query(
      `UPDATE qke_theme_nodes SET ${fields.join(',')},updated_by=$${values.length-1},updated_at=now()
       WHERE id=$${values.length} AND status='draft' RETURNING id,status`, values
    );
    if (!result.rows[0]) throw new NotFoundException('Draft theme not found or not editable.');
    return { theme: result.rows[0] };
  }

  async addLabel(themeId: string, input: unknown) {
    const body = input as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Request body must be an object.');
    const locale = typeof body.locale === 'string' ? body.locale.trim().toLowerCase() : '';
    const label = typeof body.label === 'string' ? body.label.trim() : '';
    const labelType = typeof body.labelType === 'string' ? body.labelType : 'alternate';
    if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(locale) || !label || label.length > 240 ||
        !['preferred','alternate','transliteration','keyword'].includes(labelType)) {
      throw new BadRequestException('Invalid localized label.');
    }
    const normalized = label.normalize('NFKC').replace(/\s+/g,' ').trim();
    const result = await this.database.query(
      `INSERT INTO qke_theme_labels(theme_id,locale,label,normalized_label,label_type)
       SELECT id,$2,$3,$4,$5 FROM qke_theme_nodes WHERE id=$1 AND status='draft'
       RETURNING id,theme_id,locale,label,label_type`,
      [themeId,locale,label,normalized,labelType]
    );
    if (!result.rows[0]) throw new NotFoundException('Draft theme not found.');
    return { label: result.rows[0] };
  }

  async addRelation(themeId: string, input: unknown, actor: AuthenticatedReviewer) {
    const body = input as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Request body must be an object.');
    const objectThemeId = typeof body.objectThemeId === 'string' ? body.objectThemeId.trim() : '';
    const relationType = typeof body.relationType === 'string' ? body.relationType : '';
    const evidenceNote = typeof body.evidenceNote === 'string' ? body.evidenceNote.trim() : '';
    const allowed = ['related_to','overlaps_with','contrasts_with','prerequisite_for','part_of','manifestation_of','cause_of','result_of'];
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(objectThemeId) ||
        !allowed.includes(relationType) || !evidenceNote || evidenceNote.length > 8000) {
      throw new BadRequestException('Invalid theme relation or missing evidence note.');
    }
    if (!Array.isArray(body.sources) || body.sources.length === 0 || body.sources.length > 20) {
      throw new BadRequestException('At least one supporting source is required for a semantic relation.');
    }
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const themes = await client.query<{ id:string }>(
        `SELECT id FROM qke_theme_nodes WHERE id IN ($1,$2) AND status IN ('draft','under_review','published') FOR SHARE`,
        [themeId,objectThemeId]
      );
      if (themes.rows.length !== 2) throw new NotFoundException('Both related themes must exist.');
      if (themeId === objectThemeId) throw new BadRequestException('A theme cannot be related to itself.');
      const claim = await client.query<{ id:string }>(
        `INSERT INTO knowledge_claims(subject_type,subject_id,predicate,object_type,object_id,
          claim_kind,methodology,review_status)
         VALUES('qke_theme',$1,$2,'qke_theme',$3,'semantic_relation','editorial_review','draft') RETURNING id`,
        [themeId,relationType,objectThemeId]
      );
      const claimId = claim.rows[0]!.id;
      for (const source of body.sources) {
        if (!source || typeof source !== 'object') throw new BadRequestException('Invalid source reference.');
        const item = source as Record<string, unknown>;
        const refId = typeof item.sourceReferenceId === 'string' ? item.sourceReferenceId : '';
        const support = typeof item.supportType === 'string' ? item.supportType : 'supports';
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(refId) ||
            !['supports','contradicts','contextualizes','quotes'].includes(support)) {
          throw new BadRequestException('Invalid source reference.');
        }
        await client.query(
          'INSERT INTO claim_sources(claim_id,source_reference_id,support_type,note) VALUES($1,$2,$3,$4)',
          [claimId,refId,support,typeof item.note === 'string' ? item.note.trim().slice(0,2000) : null]
        );
      }
      const relation = await client.query<{ id:string }>(
        `INSERT INTO qke_theme_relations(subject_theme_id,relation_type,object_theme_id,evidence_note,claim_id)
         VALUES($1,$2,$3,$4,$5) RETURNING id`,
        [themeId,relationType,objectThemeId,evidenceNote,claimId]
      );
      await client.query('COMMIT');
      return { relationId:relation.rows[0]!.id, claimId, status:'draft', createdBy:actor.id, evidenceNote };
    } catch(error) {
      await client.query('ROLLBACK').catch(()=>{});
      throw error;
    } finally { client.release(); }
  }

  async retireTheme(id: string, actor: AuthenticatedReviewer) {
    if (!actor.permissions.includes('qke.themes.admin')) {
      throw new ForbiddenException('Missing qke.themes.admin permission.');
    }
    const result = await this.database.query(
      `UPDATE qke_theme_nodes SET status='retired',updated_by=$2,updated_at=now()
       WHERE id=$1 AND status IN ('draft','under_review','published') RETURNING id,status`,
      [id,actor.id]
    );
    if (!result.rows[0]) throw new NotFoundException('Theme not found or already retired.');
    return { theme:result.rows[0] };
  }

  async submit(id: string, actor: AuthenticatedReviewer) {
    const labels = await this.database.query<{ id:string }>(
      `SELECT id FROM qke_theme_labels WHERE theme_id=$1 AND label_type='preferred' AND locale='ar' LIMIT 1`, [id]
    );
    if (!labels.rows[0]) throw new ConflictException('A preferred Arabic label is required before review.');
    const result = await this.database.query(
      `UPDATE qke_theme_nodes SET status='under_review',updated_by=$2,updated_at=now()
       WHERE id=$1 AND status='draft' RETURNING id,status`, [id,actor.id]
    );
    if (!result.rows[0]) throw new ConflictException('Only a draft theme can be submitted.');
    return { theme: result.rows[0] };
  }

  async approveTheme(id: string, actor: AuthenticatedReviewer) {
    if (!actor.permissions.includes('qke.themes.review')) {
      throw new ForbiddenException('Missing qke.themes.review permission.');
    }
    const parent = await this.database.query<{ parent_id:string | null; parent_status:string | null; created_by:string | null; status:string }>(
      'SELECT n.parent_id,p.status AS parent_status,n.created_by,n.status FROM qke_theme_nodes n LEFT JOIN qke_theme_nodes p ON p.id=n.parent_id WHERE n.id=$1', [id]
    );
    if (!parent.rows[0]) throw new NotFoundException('Theme not found.');
    if (parent.rows[0].created_by === actor.id) throw new ConflictException('Independent review is required; the author cannot approve their own theme.');
    if (parent.rows[0].status !== 'under_review') throw new ConflictException('Only a theme under review can be approved.');
    if (parent.rows[0].parent_id && parent.rows[0].parent_status !== 'published') throw new ConflictException('Parent theme must be published first.');
    const result = await this.database.query(
      `UPDATE qke_theme_nodes n SET status='published',updated_by=$2,updated_at=now()
       WHERE n.id=$1 AND n.status='under_review'
         AND n.created_by IS DISTINCT FROM $2
         AND (n.parent_id IS NULL OR EXISTS (
           SELECT 1 FROM qke_theme_nodes p WHERE p.id=n.parent_id AND p.status='published'
         ))
       RETURNING n.id,n.status`, [id,actor.id]
    );
    if (!result.rows[0]) throw new ConflictException('Theme status, reviewer independence, or parent status changed before approval.');
    return { theme: result.rows[0] };
  }

  async createAssignment(input: unknown, actor: AuthenticatedReviewer) {
    let value;
    try { value = validateThemeAssignmentInput(input); } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid annotation input.');
    }
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const verse = await client.query<{ id: string }>(
        'SELECT id FROM quran_verses WHERE surah_number=$1 AND ayah_number=$2',
        [value.surahNumber,value.ayahNumber]
      );
      if (!verse.rows[0]) throw new NotFoundException('Canonical Quran verse not found.');
      const theme = await client.query<{ id: string }>(
        `SELECT id FROM qke_theme_nodes WHERE id=$1 AND status IN ('draft','under_review','published') FOR SHARE`,
        [value.themeId]
      );
      if (!theme.rows[0]) throw new NotFoundException('Theme not found.');
      if (value.spanStartWord !== null) {
        const wordCount = await client.query<{ count: string }>(
          `SELECT max(w.position)::text AS count FROM quran_word_occurrences w
           JOIN quran_text_editions e ON e.id=w.edition_id
           WHERE w.verse_id=$1 AND e.is_primary_display=true`,
          [verse.rows[0].id]
        );
        const count = Number(wordCount.rows[0]?.count ?? 0);
        if (!count || value.spanEndWord! > count) throw new BadRequestException('Word span exceeds the canonical word-occurrence range for this verse.');
      }
      const claim = await client.query<{ id: string }>(
        `INSERT INTO knowledge_claims(subject_type,subject_id,predicate,object_type,object_id,
           claim_kind,methodology,confidence,review_status)
         VALUES('quran_verse',$1,'has_theme','qke_theme',$2,'thematic_annotation',$3,$4,'draft')
         RETURNING id`,
        [verse.rows[0].id,value.themeId,value.annotationMethod,value.confidence]
      );
      const claimId = claim.rows[0]!.id;
      for (const source of value.sources) {
        await client.query(
          'INSERT INTO claim_sources(claim_id,source_reference_id,support_type,note) VALUES($1,$2,$3,$4)',
          [claimId,source.sourceReferenceId,source.supportType,source.note]
        );
      }
      const assignment = await client.query<{ id: string }>(
        `INSERT INTO qke_theme_assignments(theme_id,verse_id,span_start_word,span_end_word,
           assertion_kind,evidence_note,annotation_method,confidence,claim_id,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [value.themeId,verse.rows[0].id,value.spanStartWord,value.spanEndWord,value.assertionKind,
          value.evidenceNote,value.annotationMethod,value.confidence,claimId,actor.id]
      );
      await client.query(
        `INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note)
         VALUES($1,'created',$2,$3)`,
        [assignment.rows[0]!.id,actor.id,'Created as draft annotation.']
      );
      await client.query('COMMIT');
      return { assignmentId: assignment.rows[0]!.id, claimId, reviewStatus: 'draft' };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { client.release(); }
  }

  async submitAssignment(id: string, actor: AuthenticatedReviewer) {
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query<{ claim_id:string }>(
        `SELECT claim_id FROM qke_theme_assignments WHERE id=$1 FOR UPDATE`, [id]
      );
      if (!result.rows[0]) throw new NotFoundException('Theme assignment not found.');
      const claimId = result.rows[0].claim_id;
      const updated = await client.query(
        `UPDATE knowledge_claims SET review_status='under_review'
         WHERE id=$1 AND review_status IN ('draft','rejected') RETURNING id`, [claimId]
      );
      if (!updated.rows[0]) throw new ConflictException('Only a draft or returned annotation can be submitted.');
      await client.query(
        `INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note)
         VALUES($1,'submitted',$2,'Submitted for independent review.')`, [id,actor.id]
      );
      await client.query('COMMIT');
      return { assignmentId:id, reviewStatus:'under_review' };
    } catch(error) {
      await client.query('ROLLBACK').catch(()=>{});
      throw error;
    } finally { client.release(); }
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
                WHERE cs.claim_id=c.id AND cs.support_type IN ('supports','quotes')) AS supporting_sources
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
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT sr.id,s.title,s.author_or_organization,s.source_url,s.license_identifier,
              sr.volume,sr.page,sr.chapter,sr.section,sr.locator,sr.quotation
       FROM source_references sr JOIN sources s ON s.id=sr.source_id
       WHERE ($1::text = '' OR LOWER(s.title) LIKE '%' || LOWER($1) || '%'
          OR LOWER(COALESCE(sr.locator,'')) LIKE '%' || LOWER($1) || '%'
          OR LOWER(COALESCE(sr.quotation,'')) LIKE '%' || LOWER($1) || '%')
       ORDER BY s.title,sr.volume NULLS FIRST,sr.page NULLS FIRST
       LIMIT 200`,
      [term]
    );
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

  async rejectAssignment(id: string, actor: AuthenticatedReviewer, rationaleInput: unknown) {
    const body = rationaleInput as Record<string, unknown>;
    const rationale = body && typeof body.rationale === 'string' ? body.rationale.trim() : '';
    if (!rationale || rationale.length > 8000) throw new BadRequestException('A rejection rationale is required.');
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const assignment = await client.query<{ claim_id:string; created_by:string; review_status:string }>(
        `SELECT a.claim_id,a.created_by,c.review_status
         FROM qke_theme_assignments a JOIN knowledge_claims c ON c.id=a.claim_id
         WHERE a.id=$1 FOR UPDATE`, [id]
      );
      const row = assignment.rows[0];
      if (!row) throw new NotFoundException('Theme assignment not found.');
      if (row.created_by === actor.id) throw new ConflictException('Independent review is required; the author cannot reject their own annotation.');
      if (row.review_status !== 'under_review') throw new ConflictException('Only annotations under review can be rejected.');
      await client.query(`UPDATE knowledge_claims SET review_status='rejected' WHERE id=$1`,[row.claim_id]);
      await client.query(
        `INSERT INTO claim_reviews(claim_id,reviewer_label,decision,rationale) VALUES($1,$2,'reject',$3)`,
        [row.claim_id,actor.displayName,rationale]
      );
      await client.query(
        `INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note)
         VALUES($1,'rejected',$2,$3)`, [id,actor.id,rationale]
      );
      await client.query('COMMIT');
      return { assignmentId:id, reviewStatus:'rejected' };
    } catch(error) {
      await client.query('ROLLBACK').catch(()=>{});
      throw error;
    } finally { client.release(); }
  }

  async approveAssignment(id: string, actor: AuthenticatedReviewer) {
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const assignment = await client.query<{ id:string; claim_id:string; created_by:string; theme_id:string; status:string }>(
        `SELECT a.id,a.claim_id,a.created_by,a.theme_id,c.review_status AS status
         FROM qke_theme_assignments a JOIN knowledge_claims c ON c.id=a.claim_id
         WHERE a.id=$1 FOR UPDATE`, [id]
      );
      const row = assignment.rows[0];
      if (!row) throw new NotFoundException('Theme assignment not found.');
      if (row.created_by === actor.id) throw new ConflictException('Independent review is required; the author cannot approve their own annotation.');
      const theme = await client.query<{ status:string }>('SELECT status FROM qke_theme_nodes WHERE id=$1',[row.theme_id]);
      if (theme.rows[0]?.status !== 'published') throw new ConflictException('The assigned theme must be published before annotation approval.');
      const sources = await client.query<{ count:string }>('SELECT count(*)::text AS count FROM claim_sources WHERE claim_id=$1 AND support_type IN (\'supports\',\'quotes\')',[row.claim_id]);
      if (Number(sources.rows[0]?.count ?? 0) < 1) throw new ConflictException('At least one supporting source citation is required before approval.');
      if (row.status !== 'under_review') throw new ConflictException('Only annotations under review can be approved.');
      await client.query(`UPDATE knowledge_claims SET review_status='approved' WHERE id=$1`,[row.claim_id]);
      await client.query(
        `INSERT INTO claim_reviews(claim_id,reviewer_label,decision,rationale) VALUES($1,$2,'approve','Approved through Quranic Themes review workflow.')`,
        [row.claim_id,actor.displayName]
      );
      await client.query(
        `INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note)
         VALUES($1,'approved',$2,'Independent reviewer approved the evidence-backed annotation.')`,
        [id,actor.id]
      );
      await client.query('COMMIT');
      return { assignmentId:id, reviewStatus:'approved' };
    } catch(error) {
      await client.query('ROLLBACK').catch(()=>{});
      throw error;
    } finally { client.release(); }
  }
}
