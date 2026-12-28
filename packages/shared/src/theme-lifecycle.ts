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
