export interface ThemeSqlClient {
  query<T extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: readonly unknown[]): Promise<{ rows: T[]; rowCount?: number | null }>;
}

export interface CreateThemeDraftInput {
  parentId: string | null;
  slug: string;
  nodeKind: string;
  definition: string | null;
  scopeNote: string | null;
  sortOrder: number;
  labels: Array<{ locale: string; label: string; normalizedLabel: string; labelType: string }>;
}

/** Shared persistence workflow. The caller owns the surrounding transaction. */
export async function createThemeDraft(
  db: ThemeSqlClient,
  input: CreateThemeDraftInput,
  actorId: string
): Promise<{ id: string; status: 'draft' }> {
  if (input.parentId) {
    const parent = await db.query<{ id: string }>(
      `SELECT id FROM qke_theme_nodes
       WHERE id=$1 AND status IN ('draft','under_review','published') FOR UPDATE`,
      [input.parentId]
    );
    if (!parent.rows[0]) throw new Error('Parent theme not found.');
  }
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO qke_theme_nodes(parent_id,slug,node_kind,definition,scope_note,sort_order,created_by,updated_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$7) RETURNING id`,
    [input.parentId,input.slug,input.nodeKind,input.definition,input.scopeNote,input.sortOrder,actorId]
  );
  const id = inserted.rows[0]?.id;
  if (!id) throw new Error('Theme insert did not return an identifier.');
  for (const label of input.labels) {
    await db.query(
      `INSERT INTO qke_theme_labels(theme_id,locale,label,normalized_label,label_type)
       VALUES($1,$2,$3,$4,$5)`,
      [id,label.locale,label.label,label.normalizedLabel,label.labelType]
    );
  }
  return { id, status: 'draft' };
}

/** Submit a draft theme. The caller owns the surrounding transaction. */
export async function submitTheme(db: ThemeSqlClient, themeId: string, actorId: string) {
  const theme = await db.query<{ id: string; status: string }>(
    'SELECT id,status FROM qke_theme_nodes WHERE id=$1 FOR UPDATE', [themeId]
  );
  if (!theme.rows[0]) throw new Error('Theme not found.');
  if (theme.rows[0].status !== 'draft') throw new Error('Only a draft theme can be submitted.');
  const label = await db.query<{ id: string }>(
    "SELECT id FROM qke_theme_labels WHERE theme_id=$1 AND locale='ar' AND label_type='preferred' LIMIT 1", [themeId]
  );
  if (!label.rows[0]) throw new Error('A preferred Arabic label is required before review.');
  const result = await db.query(
    "UPDATE qke_theme_nodes SET status='under_review',updated_by=$2,updated_at=now() WHERE id=$1 AND status='draft' RETURNING id,status",
    [themeId, actorId]
  );
  if (!result.rows[0]) throw new Error('Theme state changed before submission.');
  return result.rows[0];
}

/** Approve a theme only after independent review and parent publication. */
export async function approveTheme(db: ThemeSqlClient, themeId: string, actorId: string) {
  const selected = await db.query<{ id: string; parent_id: string | null; created_by: string | null; status: string }>(
    'SELECT id,parent_id,created_by,status FROM qke_theme_nodes WHERE id=$1 FOR UPDATE', [themeId]
  );
  const theme = selected.rows[0];
  if (!theme) throw new Error('Theme not found.');
  if (theme.created_by === actorId) throw new Error('Independent review is required; the author cannot approve their own theme.');
  if (theme.status !== 'under_review') throw new Error('Only a theme under review can be approved.');
  if (theme.parent_id) {
    const parent = await db.query<{ status: string }>(
      'SELECT status FROM qke_theme_nodes WHERE id=$1 FOR SHARE', [theme.parent_id]
    );
    if (parent.rows[0]?.status !== 'published') throw new Error('Parent theme must be published first.');
  }
  const result = await db.query(
    `UPDATE qke_theme_nodes SET status='published',updated_by=$2,updated_at=now()
     WHERE id=$1 AND status='under_review' AND created_by IS DISTINCT FROM $2
     RETURNING id,status`, [themeId, actorId]
  );
  if (!result.rows[0]) throw new Error('Theme status, reviewer independence, or parent status changed before approval.');
  return result.rows[0];
}

/** Retire a theme under a row lock. The caller enforces the admin permission. */
export async function retireTheme(db: ThemeSqlClient, themeId: string, actorId: string) {
  const selected = await db.query<{ id: string; status: string }>(
    'SELECT id,status FROM qke_theme_nodes WHERE id=$1 FOR UPDATE', [themeId]
  );
  if (!selected.rows[0] || selected.rows[0].status === 'retired') throw new Error('Theme not found or already retired.');
  const descendants = await db.query<{count:string}>(
    `WITH RECURSIVE tree(id,status) AS (
       SELECT id,status FROM qke_theme_nodes WHERE parent_id=$1
       UNION
       SELECT child.id,child.status FROM qke_theme_nodes child JOIN tree parent ON child.parent_id=parent.id
     )
     SELECT count(*)::text AS count FROM tree WHERE status IN ('under_review','published')`,[themeId]
  );
  if(Number(descendants.rows[0]?.count??0)>0) throw new Error('Retire published or under-review descendant themes before retiring this theme.');
  const activeAssignments=await db.query<{count:string}>(
    `SELECT count(*)::text AS count FROM qke_theme_assignments a
     JOIN knowledge_claims c ON c.id=a.claim_id
     WHERE a.theme_id=$1 AND c.review_status IN ('under_review','approved')`,[themeId]
  );
  if(Number(activeAssignments.rows[0]?.count??0)>0) throw new Error('Supersede active reviewed annotations before retiring this theme.');
  const activeRelations=await db.query<{count:string}>(
    `SELECT count(*)::text AS count FROM qke_theme_relations r JOIN knowledge_claims c ON c.id=r.claim_id
     WHERE (r.subject_theme_id=$1 OR r.object_theme_id=$1) AND c.review_status IN ('under_review','approved')`,[themeId]
  );
  if(Number(activeRelations.rows[0]?.count??0)>0) throw new Error('Supersede active reviewed semantic relations before retiring this theme.');
  const result = await db.query(
    "UPDATE qke_theme_nodes SET status='retired',updated_by=$2,updated_at=now() WHERE id=$1 AND status IN ('draft','under_review','published') RETURNING id,status",
    [themeId, actorId]
  );
  if (!result.rows[0]) throw new Error('Theme not found or already retired.');
  return result.rows[0];
}

/**
 * Serialize assignment creation for a theme/verse pair and reject duplicate or
 * intersecting active spans. A verse-level annotation (NULL span) covers the
 * complete verse. Caller must hold a transaction.
 */
export async function assertNoOverlappingThemeAssignment(
  db: ThemeSqlClient,
  input: { themeId: string; verseId: string; spanStartWord: number | null; spanEndWord: number | null; excludeAssignmentId?: string }
): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    `qke-theme-assignment:${input.themeId}:${input.verseId}`
  ]);
  const existing = await db.query<{ span_start_word: number | null; span_end_word: number | null }>(
    `SELECT a.span_start_word,a.span_end_word
     FROM qke_theme_assignments a
     JOIN knowledge_claims c ON c.id=a.claim_id
     WHERE a.theme_id=$1 AND a.verse_id=$2
       AND ($3::uuid IS NULL OR a.id<>$3)
       AND c.review_status IN ('draft','under_review','approved')
     FOR UPDATE OF a`,
    [input.themeId,input.verseId,input.excludeAssignmentId ?? null]
  );
  for (const row of existing.rows) {
    const existingIsVerseLevel = row.span_start_word === null || row.span_end_word === null;
    const incomingIsVerseLevel = input.spanStartWord === null || input.spanEndWord === null;
    const overlaps = existingIsVerseLevel || incomingIsVerseLevel ||
      (input.spanStartWord! <= row.span_end_word! && row.span_start_word! <= input.spanEndWord!);
    if (overlaps) throw new Error('An active theme annotation already covers this verse or an overlapping word span.');
  }
}


export async function submitThemeAssignment(db: ThemeSqlClient, assignmentId: string, actorId: string) {
  const selected = await db.query<{ claim_id:string; review_status:string }>(
    `SELECT a.claim_id,c.review_status FROM qke_theme_assignments a
     JOIN knowledge_claims c ON c.id=a.claim_id WHERE a.id=$1 FOR UPDATE OF a,c`, [assignmentId]
  );
  const row=selected.rows[0];
  if(!row) throw new Error('Theme assignment not found.');
  if(!['draft','rejected'].includes(row.review_status)) throw new Error('Only a draft or returned annotation can be submitted.');
  const updated=await db.query(
    `UPDATE knowledge_claims SET review_status='under_review'
     WHERE id=$1 AND review_status IN ('draft','rejected') RETURNING id`,[row.claim_id]
  );
  if(!updated.rows[0]) throw new Error('Assignment state changed before submission.');
  await db.query(`INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note,request_id)
    VALUES($1,'submitted',$2,'Submitted for independent review.',COALESCE(NULLIF(current_setting('qke.request_id',true),'')::uuid,gen_random_uuid()))`,[assignmentId,actorId]);
  return {assignmentId,reviewStatus:'under_review' as const};
}

export async function approveThemeAssignment(db: ThemeSqlClient, assignmentId: string, actorId: string, reviewerLabel: string) {
  const selected=await db.query<{claim_id:string;created_by:string;theme_id:string;review_status:string}>(
    `SELECT a.claim_id,a.created_by,a.theme_id,c.review_status
     FROM qke_theme_assignments a JOIN knowledge_claims c ON c.id=a.claim_id
     WHERE a.id=$1 FOR UPDATE OF a,c`,[assignmentId]
  );
  const row=selected.rows[0];
  if(!row) throw new Error('Theme assignment not found.');
  if(row.created_by===actorId) throw new Error('Independent review is required; the author cannot approve their own annotation.');
  if(row.review_status!=='under_review') throw new Error('Only annotations under review can be approved.');
  const theme=await db.query<{status:string}>('SELECT status FROM qke_theme_nodes WHERE id=$1 FOR SHARE',[row.theme_id]);
  if(theme.rows[0]?.status!=='published') throw new Error('The assigned theme must be published before annotation approval.');
  const sources=await db.query<{count:string}>(`SELECT count(*)::text AS count FROM claim_sources WHERE claim_id=$1 AND support_type IN ('supports','quotes')`,[row.claim_id]);
  if(Number(sources.rows[0]?.count??0)<1) throw new Error('At least one supporting source citation is required before approval.');
  const updated=await db.query(`UPDATE knowledge_claims SET review_status='approved' WHERE id=$1 AND review_status='under_review' RETURNING id`,[row.claim_id]);
  if(!updated.rows[0]) throw new Error('Assignment state changed before approval.');
  await db.query(`INSERT INTO claim_reviews(claim_id,reviewer_label,decision,rationale)
    VALUES($1,$2,'approve','Approved through Quranic Themes review workflow.')`,[row.claim_id,reviewerLabel]);
  await db.query(`INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note,request_id)
    VALUES($1,'approved',$2,'Independent reviewer approved the evidence-backed annotation.',COALESCE(NULLIF(current_setting('qke.request_id',true),'')::uuid,gen_random_uuid()))`,[assignmentId,actorId]);
  return {assignmentId,reviewStatus:'approved' as const};
}

export async function rejectThemeAssignment(db: ThemeSqlClient, assignmentId: string, actorId: string, reviewerLabel: string, rationaleInput: string) {
  const rationale=rationaleInput.trim();
  if(!rationale||rationale.length>8000) throw new Error('A rejection rationale is required (max 8000 characters).');
  const selected=await db.query<{claim_id:string;created_by:string;review_status:string}>(
    `SELECT a.claim_id,a.created_by,c.review_status FROM qke_theme_assignments a
     JOIN knowledge_claims c ON c.id=a.claim_id WHERE a.id=$1 FOR UPDATE OF a,c`,[assignmentId]
  );
  const row=selected.rows[0];
  if(!row) throw new Error('Theme assignment not found.');
  if(row.created_by===actorId) throw new Error('Independent review is required; the author cannot reject their own annotation.');
  if(row.review_status!=='under_review') throw new Error('Only annotations under review can be rejected.');
  const updated=await db.query(`UPDATE knowledge_claims SET review_status='rejected' WHERE id=$1 AND review_status='under_review' RETURNING id`,[row.claim_id]);
  if(!updated.rows[0]) throw new Error('Assignment state changed before rejection.');
  await db.query(`INSERT INTO claim_reviews(claim_id,reviewer_label,decision,rationale) VALUES($1,$2,'reject',$3)`,[row.claim_id,reviewerLabel,rationale]);
  await db.query(`INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note,request_id)
    VALUES($1,'rejected',$2,$3,COALESCE(NULLIF(current_setting('qke.request_id',true),'')::uuid,gen_random_uuid()))`,[assignmentId,actorId,rationale]);
  return {assignmentId,reviewStatus:'rejected' as const};
}

export async function createThemeAssignment(db: ThemeSqlClient, input: import('./quranic-themes.js').CreateThemeAssignmentInput, actorId: string) {
  const verse = await db.query<{id:string}>('SELECT id FROM quran_verses WHERE surah_number=$1 AND ayah_number=$2',[input.surahNumber,input.ayahNumber]);
  if (!verse.rows[0]) throw new Error('Canonical Quran verse not found.');
  const theme = await db.query<{id:string}>("SELECT id FROM qke_theme_nodes WHERE id=$1 AND status IN ('draft','under_review','published') FOR SHARE",[input.themeId]);
  if (!theme.rows[0]) throw new Error('Theme not found.');
  await assertNoOverlappingThemeAssignment(db,{themeId:input.themeId,verseId:verse.rows[0].id,spanStartWord:input.spanStartWord,spanEndWord:input.spanEndWord});
  if (input.spanStartWord !== null) {
    const wordCount = await db.query<{count:string}>(`SELECT max(w.position)::text AS count FROM quran_word_occurrences w JOIN quran_text_editions e ON e.id=w.edition_id WHERE w.verse_id=$1 AND e.is_primary_display=true`,[verse.rows[0].id]);
    const count = Number(wordCount.rows[0]?.count ?? 0);
    if (!count || input.spanEndWord! > count) throw new Error('Word span exceeds the canonical word-occurrence range for this verse.');
  }
  const claim = await db.query<{id:string}>(`INSERT INTO knowledge_claims(subject_type,subject_id,predicate,object_type,object_id,claim_kind,methodology,confidence,review_status) VALUES('quran_verse',$1,'has_theme','qke_theme',$2,'thematic_annotation',$3,$4,'draft') RETURNING id`,[verse.rows[0].id,input.themeId,input.annotationMethod,input.confidence]);
  const claimId = claim.rows[0]!.id;
  for (const source of input.sources) await db.query('INSERT INTO claim_sources(claim_id,source_reference_id,support_type,note) VALUES($1,$2,$3,$4)',[claimId,source.sourceReferenceId,source.supportType,source.note]);
  const assignment = await db.query<{id:string}>(`INSERT INTO qke_theme_assignments(theme_id,verse_id,span_start_word,span_end_word,assertion_kind,evidence_note,annotation_method,confidence,claim_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,[input.themeId,verse.rows[0].id,input.spanStartWord,input.spanEndWord,input.assertionKind,input.evidenceNote,input.annotationMethod,input.confidence,claimId,actorId]);
  await db.query(`INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note,request_id) VALUES($1,'created',$2,'Created as draft annotation.',COALESCE(NULLIF(current_setting('qke.request_id',true),'')::uuid,gen_random_uuid()))`,[assignment.rows[0]!.id,actorId]);
  return {assignmentId:assignment.rows[0]!.id,claimId,reviewStatus:'draft' as const};
}


export async function updateThemeAssignment(
  db: ThemeSqlClient,
  assignmentId: string,
  input: import('./quranic-themes.js').CreateThemeAssignmentInput,
  actorId: string
) {
  const selected=await db.query<{claim_id:string;theme_id:string;verse_id:string;review_status:string}>(
    `SELECT a.claim_id,a.theme_id,a.verse_id,c.review_status
     FROM qke_theme_assignments a JOIN knowledge_claims c ON c.id=a.claim_id
     WHERE a.id=$1 FOR UPDATE OF a,c`,[assignmentId]
  );
  const row=selected.rows[0];
  if(!row) throw new Error('Theme assignment not found.');
  if(!['draft','rejected'].includes(row.review_status)) throw new Error('Only draft or rejected annotations can be edited.');
  const verse=await db.query<{id:string}>('SELECT id FROM quran_verses WHERE surah_number=$1 AND ayah_number=$2',[input.surahNumber,input.ayahNumber]);
  if(!verse.rows[0]) throw new Error('Canonical Quran verse not found.');
  const theme=await db.query<{id:string}>("SELECT id FROM qke_theme_nodes WHERE id=$1 AND status IN ('draft','under_review','published') FOR SHARE",[input.themeId]);
  if(!theme.rows[0]) throw new Error('Theme not found.');
  await assertNoOverlappingThemeAssignment(db,{
    themeId:input.themeId,verseId:verse.rows[0].id,spanStartWord:input.spanStartWord,
    spanEndWord:input.spanEndWord,excludeAssignmentId:assignmentId
  });
  if(input.spanStartWord!==null){
    const words=await db.query<{count:string}>(`SELECT max(w.position)::text AS count
      FROM quran_word_occurrences w JOIN quran_text_editions e ON e.id=w.edition_id
      WHERE w.verse_id=$1 AND e.is_primary_display=true`,[verse.rows[0].id]);
    const count=Number(words.rows[0]?.count??0);
    if(!count||input.spanEndWord!>count) throw new Error('Word span exceeds the canonical word-occurrence range for this verse.');
  }
  await db.query(`UPDATE knowledge_claims SET subject_id=$2,object_id=$3,methodology=$4,confidence=$5
    WHERE id=$1`,[row.claim_id,verse.rows[0].id,input.themeId,input.annotationMethod,input.confidence]);
  await db.query('DELETE FROM claim_sources WHERE claim_id=$1',[row.claim_id]);
  for(const source of input.sources) await db.query(
    'INSERT INTO claim_sources(claim_id,source_reference_id,support_type,note) VALUES($1,$2,$3,$4)',
    [row.claim_id,source.sourceReferenceId,source.supportType,source.note]
  );
  await db.query(`UPDATE qke_theme_assignments SET theme_id=$2,verse_id=$3,span_start_word=$4,span_end_word=$5,
    assertion_kind=$6,evidence_note=$7,annotation_method=$8,confidence=$9,updated_at=now()
    WHERE id=$1`,[assignmentId,input.themeId,verse.rows[0].id,input.spanStartWord,input.spanEndWord,
    input.assertionKind,input.evidenceNote,input.annotationMethod,input.confidence]);
  await db.query(`INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note,event_payload,request_id)
    VALUES($1,'commented',$2,'Draft annotation edited.',jsonb_build_object('reviewStatus', $3),COALESCE(NULLIF(current_setting('qke.request_id',true),'')::uuid,gen_random_uuid()))`,
    [assignmentId,actorId,row.review_status]);
  return {assignmentId,claimId:row.claim_id,reviewStatus:row.review_status};
}

export async function supersedeThemeAssignment(db: ThemeSqlClient, assignmentId: string, actorId: string, rationaleInput: string) {
  const rationale=rationaleInput.trim();
  if(!rationale||rationale.length>8000) throw new Error('A supersede rationale is required (max 8000 characters).');
  const selected=await db.query<{claim_id:string;created_by:string|null;review_status:string}>(
    `SELECT a.claim_id,a.created_by,c.review_status FROM qke_theme_assignments a
     JOIN knowledge_claims c ON c.id=a.claim_id WHERE a.id=$1 FOR UPDATE OF a,c`,[assignmentId]
  );
  const row=selected.rows[0];
  if(!row) throw new Error('Theme assignment not found.');
  if(row.review_status==='superseded') throw new Error('Theme assignment is already superseded.');
  if(row.created_by===actorId) throw new Error('Independent review is required; the annotation author cannot supersede their own annotation.');
  const updated=await db.query(`UPDATE knowledge_claims SET review_status='superseded'
    WHERE id=$1 AND review_status=$2 RETURNING id`,[row.claim_id,row.review_status]);
  if(!updated.rows[0]) throw new Error('Assignment state changed before superseding.');
  await db.query(`INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note,event_payload,request_id)
    VALUES($1,'superseded',$2,$3,jsonb_build_object('previousStatus',$4),COALESCE(NULLIF(current_setting('qke.request_id',true),'')::uuid,gen_random_uuid()))`,
    [assignmentId,actorId,rationale,row.review_status]);
  return {assignmentId,reviewStatus:'superseded' as const};
}


export async function createThemeLabel(
  db: ThemeSqlClient, themeId: string,
  input: {locale:string;label:string;labelType:'preferred'|'alternate'|'transliteration'|'keyword'},
  actorId: string
) {
  const locale=input.locale.trim().toLowerCase(), label=input.label.trim();
  if(!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(locale)||!label||label.length>240||
    !['preferred','alternate','transliteration','keyword'].includes(input.labelType)) throw new Error('Invalid localized label.');
  const theme=await db.query<{id:string}>("SELECT id FROM qke_theme_nodes WHERE id=$1 AND status='draft' FOR UPDATE",[themeId]);
  if(!theme.rows[0]) throw new Error('Draft theme not found.');
  const result=await db.query(`INSERT INTO qke_theme_labels(theme_id,locale,label,normalized_label,label_type)
    VALUES($1,$2,$3,$4,$5) RETURNING id,theme_id,locale,label,normalized_label,label_type`,
    [themeId,locale,label,label.normalize('NFKC').replace(/\s+/g,' ').trim(),input.labelType]);
  await db.query('UPDATE qke_theme_nodes SET updated_by=$2,updated_at=now() WHERE id=$1',[themeId,actorId]);
  return result.rows[0];
}

export async function updateThemeLabel(
  db: ThemeSqlClient, themeId: string, labelId: string,
  input: {locale:string;label:string;labelType:'preferred'|'alternate'|'transliteration'|'keyword'},
  actorId: string
) {
  const locale=input.locale.trim().toLowerCase(), label=input.label.trim();
  if(!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(locale)||!label||label.length>240||!['preferred','alternate','transliteration','keyword'].includes(input.labelType)) throw new Error('Invalid localized label.');
  const theme=await db.query<{id:string}>("SELECT id FROM qke_theme_nodes WHERE id=$1 AND status='draft' FOR UPDATE",[themeId]);
  if(!theme.rows[0]) throw new Error('Draft theme not found.');
  const updated=await db.query(`UPDATE qke_theme_labels SET locale=$3,label=$4,normalized_label=$5,label_type=$6
    WHERE id=$1 AND theme_id=$2 RETURNING id,theme_id,locale,label,normalized_label,label_type`,
    [labelId,themeId,locale,label,label.normalize('NFKC').replace(/\s+/g,' ').trim(),input.labelType]);
  if(!updated.rows[0]) throw new Error('Theme label not found.');
  await db.query(`UPDATE qke_theme_nodes SET updated_by=$2,updated_at=now() WHERE id=$1`,[themeId,actorId]);
  return updated.rows[0];
}

export async function deleteThemeLabel(db: ThemeSqlClient, themeId: string, labelId: string, actorId: string) {
  const theme=await db.query<{id:string}>("SELECT id FROM qke_theme_nodes WHERE id=$1 AND status='draft' FOR UPDATE",[themeId]);
  if(!theme.rows[0]) throw new Error('Draft theme not found.');
  const label=await db.query<{locale:string;label_type:string}>('SELECT locale,label_type FROM qke_theme_labels WHERE id=$1 AND theme_id=$2 FOR UPDATE',[labelId,themeId]);
  if(!label.rows[0]) throw new Error('Theme label not found.');
  if(label.rows[0].locale==='ar'&&label.rows[0].label_type==='preferred'){
    const alternatives=await db.query<{id:string}>("SELECT id FROM qke_theme_labels WHERE theme_id=$1 AND locale='ar' AND label_type='preferred' AND id<>$2",[themeId,labelId]);
    if(!alternatives.rows[0]) throw new Error('A draft theme must retain a preferred Arabic label.');
  }
  await db.query('DELETE FROM qke_theme_labels WHERE id=$1 AND theme_id=$2',[labelId,themeId]);
  await db.query('UPDATE qke_theme_nodes SET updated_by=$2,updated_at=now() WHERE id=$1',[themeId,actorId]);
  return {themeId,labelId,deleted:true};
}

export async function supersedeThemeRelation(db: ThemeSqlClient, relationId: string, actorId: string, rationaleInput: string) {
  const rationale=rationaleInput.trim();
  if(!rationale||rationale.length>8000) throw new Error('A supersede rationale is required (max 8000 characters).');
  const selected=await db.query<{claim_id:string;created_by:string|null;review_status:string}>(
    `SELECT r.claim_id,r.created_by,c.review_status FROM qke_theme_relations r
     JOIN knowledge_claims c ON c.id=r.claim_id WHERE r.id=$1 FOR UPDATE OF r,c`,[relationId]
  );
  const row=selected.rows[0];
  if(!row) throw new Error('Theme relation not found.');
  if(row.review_status==='superseded') throw new Error('Theme relation is already superseded.');
  if(row.created_by===actorId) throw new Error('Independent review is required; the relation author cannot supersede their own relation.');
  await db.query("UPDATE knowledge_claims SET review_status='superseded' WHERE id=$1",[row.claim_id]);
  await emitThemeRelationEvent(db,relationId,'superseded');
  await db.query(`INSERT INTO claim_reviews(claim_id,reviewer_label,decision,rationale)
    VALUES($1,$2,'request_changes',$3)`,[row.claim_id,actorId,rationale]);
  return {relationId,claimId:row.claim_id,reviewStatus:'superseded' as const};
}


export async function updateThemeDraft(
  db: ThemeSqlClient, themeId: string,
  input: Partial<import('./quranic-themes.js').CreateThemeInput>, actorId: string
) {
  const current=await db.query<{id:string;status:string}>('SELECT id,status FROM qke_theme_nodes WHERE id=$1 FOR UPDATE',[themeId]);
  if(!current.rows[0]||current.rows[0].status!=='draft') throw new Error('Draft theme not found or not editable.');
  const fields:string[]=[],values:unknown[]=[];
  const set=(column:string,value:unknown)=>{values.push(value);fields.push(`${column}=$${values.length}`);};
  if(input.slug!==undefined)set('slug',input.slug);
  if(input.nodeKind!==undefined)set('node_kind',input.nodeKind);
  if(input.definition!==undefined)set('definition',input.definition);
  if(input.scopeNote!==undefined)set('scope_note',input.scopeNote);
  if(input.sortOrder!==undefined)set('sort_order',input.sortOrder);
  if(input.parentId!==undefined){
    if(input.parentId===themeId) throw new Error('A theme cannot be its own parent.');
    if(input.parentId){
      const parent=await db.query<{id:string}>("SELECT id FROM qke_theme_nodes WHERE id=$1 AND status IN ('draft','under_review','published') FOR UPDATE",[input.parentId]);
      if(!parent.rows[0]) throw new Error('Parent theme not found.');
    }
    set('parent_id',input.parentId);
  }
  if(!fields.length) throw new Error('No editable fields supplied.');
  values.push(actorId,themeId);
  const result=await db.query(`UPDATE qke_theme_nodes SET ${fields.join(',')},updated_by=$${values.length-1},updated_at=now()
    WHERE id=$${values.length} AND status='draft' RETURNING id,status`,values);
  if(!result.rows[0]) throw new Error('Draft theme not found or not editable.');
  return result.rows[0];
}

export async function createThemeRelation(
  db: ThemeSqlClient,
  input: {subjectThemeId:string;objectThemeId:string;relationType:string;evidenceNote:string;sources:Array<{sourceReferenceId:string;supportType:string;note:string|null}>},
  actorId: string
) {
  if(input.subjectThemeId===input.objectThemeId) throw new Error('A theme cannot be related to itself.');
  const allowed=['related_to','overlaps_with','contrasts_with','prerequisite_for','part_of','manifestation_of','cause_of','result_of'];
  if(!allowed.includes(input.relationType)||!input.evidenceNote.trim()||input.evidenceNote.length>8000) throw new Error('Invalid theme relation or missing evidence note.');
  if(!input.sources.length||input.sources.length>20) throw new Error('At least one supporting source is required for a semantic relation.');
  const themes=await db.query<{id:string}>(`SELECT id FROM qke_theme_nodes WHERE id IN ($1,$2)
    AND status IN ('draft','under_review','published') FOR SHARE`,[input.subjectThemeId,input.objectThemeId]);
  if(themes.rows.length!==2) throw new Error('Both related themes must exist.');
  const claim=await db.query<{id:string}>(`INSERT INTO knowledge_claims(subject_type,subject_id,predicate,object_type,object_id,
    claim_kind,methodology,review_status) VALUES('qke_theme',$1,$2,'qke_theme',$3,'semantic_relation','editorial_review','draft') RETURNING id`,
    [input.subjectThemeId,input.relationType,input.objectThemeId]);
  const claimId=claim.rows[0]!.id;
  for(const source of input.sources){
    if(!['supports','contradicts','contextualizes','quotes'].includes(source.supportType)) throw new Error('Invalid source support type.');
    await db.query('INSERT INTO claim_sources(claim_id,source_reference_id,support_type,note) VALUES($1,$2,$3,$4)',
      [claimId,source.sourceReferenceId,source.supportType,source.note]);
  }
  const relation=await db.query<{id:string}>(`INSERT INTO qke_theme_relations(subject_theme_id,relation_type,object_theme_id,evidence_note,claim_id,created_by)
    VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[input.subjectThemeId,input.relationType,input.objectThemeId,input.evidenceNote,claimId,actorId]);
  return {relationId:relation.rows[0]!.id,claimId,reviewStatus:'draft' as const,createdBy:actorId};
}

export async function updateThemeRelation(
  db: ThemeSqlClient, relationId: string,
  input: {objectThemeId:string;relationType:string;evidenceNote:string;sources:Array<{sourceReferenceId:string;supportType:string;note:string|null}>},
  actorId: string
) {
  const selected=await db.query<{claim_id:string;subject_theme_id:string;review_status:string}>(
    `SELECT r.claim_id,r.subject_theme_id,c.review_status FROM qke_theme_relations r
     JOIN knowledge_claims c ON c.id=r.claim_id WHERE r.id=$1 FOR UPDATE OF r,c`,[relationId]);
  const row=selected.rows[0];
  if(!row) throw new Error('Theme relation not found.');
  if(!['draft','rejected'].includes(row.review_status)) throw new Error('Only draft or rejected relations can be edited.');
  const allowed=['related_to','overlaps_with','contrasts_with','prerequisite_for','part_of','manifestation_of','cause_of','result_of'];
  if(row.subject_theme_id===input.objectThemeId||!allowed.includes(input.relationType)||!input.evidenceNote.trim()||input.evidenceNote.length>8000||!input.sources.length||input.sources.length>20) throw new Error('Invalid theme relation or supporting sources.');
  const object=await db.query<{id:string}>("SELECT id FROM qke_theme_nodes WHERE id=$1 AND status IN ('draft','under_review','published') FOR SHARE",[input.objectThemeId]);
  if(!object.rows[0]) throw new Error('Related theme not found.');
  await db.query('UPDATE knowledge_claims SET predicate=$2,object_id=$3 WHERE id=$1',[row.claim_id,input.relationType,input.objectThemeId]);
  await db.query('UPDATE qke_theme_relations SET relation_type=$2,object_theme_id=$3,evidence_note=$4 WHERE id=$1',
    [relationId,input.relationType,input.objectThemeId,input.evidenceNote]);
  await db.query('DELETE FROM claim_sources WHERE claim_id=$1',[row.claim_id]);
  for(const source of input.sources) await db.query(
    'INSERT INTO claim_sources(claim_id,source_reference_id,support_type,note) VALUES($1,$2,$3,$4)',
    [row.claim_id,source.sourceReferenceId,source.supportType,source.note]);
  return {relationId,claimId:row.claim_id,reviewStatus:row.review_status,updatedBy:actorId};
}


async function emitThemeRelationEvent(db: ThemeSqlClient, relationId: string, eventType: 'submitted'|'approved'|'rejected'|'superseded') {
  await db.query("SELECT set_config('qke.event_type',$1,true)",[eventType]);
  await db.query('UPDATE qke_theme_relations SET evidence_note=evidence_note WHERE id=$1',[relationId]);
}

export async function submitThemeRelation(db: ThemeSqlClient, relationId: string, actorId: string) {
  const selected=await db.query<{claim_id:string;review_status:string}>(
    `SELECT r.claim_id,c.review_status FROM qke_theme_relations r
     JOIN knowledge_claims c ON c.id=r.claim_id WHERE r.id=$1 FOR UPDATE OF r,c`,[relationId]);
  const row=selected.rows[0];
  if(!row) throw new Error('Theme relation not found.');
  if(!['draft','rejected'].includes(row.review_status)) throw new Error('Only draft or rejected relations can be submitted.');
  const updated=await db.query("UPDATE knowledge_claims SET review_status='under_review' WHERE id=$1 AND review_status=$2 RETURNING id",[row.claim_id,row.review_status]);
  if(!updated.rows[0]) throw new Error('Relation state changed before submission.');
  await emitThemeRelationEvent(db,relationId,'submitted');
  return {relationId,reviewStatus:'under_review' as const,submittedBy:actorId};
}

export async function approveThemeRelation(db: ThemeSqlClient, relationId: string, actorId: string, reviewerLabel: string) {
  const selected=await db.query<{claim_id:string;created_by:string|null;subject_theme_id:string;object_theme_id:string;review_status:string}>(
    `SELECT r.claim_id,r.created_by,r.subject_theme_id,r.object_theme_id,c.review_status
     FROM qke_theme_relations r JOIN knowledge_claims c ON c.id=r.claim_id
     WHERE r.id=$1 FOR UPDATE OF r,c`,[relationId]);
  const row=selected.rows[0];
  if(!row) throw new Error('Theme relation not found.');
  if(row.created_by===actorId) throw new Error('Independent review is required; the relation author cannot approve their own relation.');
  if(row.review_status!=='under_review') throw new Error('Only relations under review can be approved.');
  const themes=await db.query<{id:string;status:string}>('SELECT id,status FROM qke_theme_nodes WHERE id IN ($1,$2) FOR SHARE',[row.subject_theme_id,row.object_theme_id]);
  if(themes.rows.length!==2||themes.rows.some(theme=>theme.status!=='published')) throw new Error('Both related themes must be published before relation approval.');
  const sources=await db.query<{count:string}>(`SELECT count(*)::text AS count FROM claim_sources WHERE claim_id=$1 AND support_type IN ('supports','quotes')`,[row.claim_id]);
  if(Number(sources.rows[0]?.count??0)<1) throw new Error('At least one supporting source citation is required before relation approval.');
  const updated=await db.query("UPDATE knowledge_claims SET review_status='approved' WHERE id=$1 AND review_status='under_review' RETURNING id",[row.claim_id]);
  if(!updated.rows[0]) throw new Error('Relation state changed before approval.');
  await db.query(`INSERT INTO claim_reviews(claim_id,reviewer_label,decision,rationale)
    VALUES($1,$2,'approve','Approved through Quranic Themes relation review workflow.')`,[row.claim_id,reviewerLabel]);
  await emitThemeRelationEvent(db,relationId,'approved');
  return {relationId,reviewStatus:'approved' as const};
}

export async function rejectThemeRelation(db: ThemeSqlClient, relationId: string, actorId: string, reviewerLabel: string, rationaleInput: string) {
  const rationale=rationaleInput.trim();
  if(!rationale||rationale.length>8000) throw new Error('A rejection rationale is required (max 8000 characters).');
  const selected=await db.query<{claim_id:string;created_by:string|null;review_status:string}>(
    `SELECT r.claim_id,r.created_by,c.review_status FROM qke_theme_relations r
     JOIN knowledge_claims c ON c.id=r.claim_id WHERE r.id=$1 FOR UPDATE OF r,c`,[relationId]);
  const row=selected.rows[0];
  if(!row) throw new Error('Theme relation not found.');
  if(row.created_by===actorId) throw new Error('Independent review is required; the relation author cannot reject their own relation.');
  if(row.review_status!=='under_review') throw new Error('Only relations under review can be rejected.');
  const updated=await db.query("UPDATE knowledge_claims SET review_status='rejected' WHERE id=$1 AND review_status='under_review' RETURNING id",[row.claim_id]);
  if(!updated.rows[0]) throw new Error('Relation state changed before rejection.');
  await db.query(`INSERT INTO claim_reviews(claim_id,reviewer_label,decision,rationale) VALUES($1,$2,'reject',$3)`,[row.claim_id,reviewerLabel,rationale]);
  await emitThemeRelationEvent(db,relationId,'rejected');
  return {relationId,reviewStatus:'rejected' as const};
}
