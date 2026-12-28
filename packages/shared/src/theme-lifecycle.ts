export interface ThemeSqlClient {
  query<T = Record<string, unknown>>(sql: string, values?: readonly unknown[]): Promise<{ rows: T[]; rowCount?: number | null }>;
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
  input: { themeId: string; verseId: string; spanStartWord: number | null; spanEndWord: number | null }
): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    `qke-theme-assignment:${input.themeId}:${input.verseId}`
  ]);
  const existing = await db.query<{ span_start_word: number | null; span_end_word: number | null }>(
    `SELECT a.span_start_word,a.span_end_word
     FROM qke_theme_assignments a
     JOIN knowledge_claims c ON c.id=a.claim_id
     WHERE a.theme_id=$1 AND a.verse_id=$2
       AND c.review_status IN ('draft','under_review','approved')
     FOR UPDATE OF a`,
    [input.themeId,input.verseId]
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
  await db.query(`INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note)
    VALUES($1,'submitted',$2,'Submitted for independent review.')`,[assignmentId,actorId]);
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
  const sources=await db.query<{count:string}>(\"SELECT count(*)::text AS count FROM claim_sources WHERE claim_id=$1 AND support_type IN ('supports','quotes')\",[row.claim_id]);
  if(Number(sources.rows[0]?.count??0)<1) throw new Error('At least one supporting source citation is required before approval.');
  const updated=await db.query(\"UPDATE knowledge_claims SET review_status='approved' WHERE id=$1 AND review_status='under_review' RETURNING id\",[row.claim_id]);
  if(!updated.rows[0]) throw new Error('Assignment state changed before approval.');
  await db.query(`INSERT INTO claim_reviews(claim_id,reviewer_label,decision,rationale)
    VALUES($1,$2,'approve','Approved through Quranic Themes review workflow.')`,[row.claim_id,reviewerLabel]);
  await db.query(`INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note)
    VALUES($1,'approved',$2,'Independent reviewer approved the evidence-backed annotation.')`,[assignmentId,actorId]);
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
  const updated=await db.query(\"UPDATE knowledge_claims SET review_status='rejected' WHERE id=$1 AND review_status='under_review' RETURNING id\",[row.claim_id]);
  if(!updated.rows[0]) throw new Error('Assignment state changed before rejection.');
  await db.query(`INSERT INTO claim_reviews(claim_id,reviewer_label,decision,rationale) VALUES($1,$2,'reject',$3)`,[row.claim_id,reviewerLabel,rationale]);
  await db.query(`INSERT INTO qke_theme_assignment_events(assignment_id,event_type,actor_ref,note)
    VALUES($1,'rejected',$2,$3)`,[assignmentId,actorId,rationale]);
  return {assignmentId,reviewStatus:'rejected' as const};
}
