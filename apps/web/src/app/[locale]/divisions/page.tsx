import {
  DivisionsExplorer,
  type PublicDivisionItem,
  type PublicThemeItem
} from '@/components/knowledge/divisions-explorer';
import { getDb } from '@/lib/qke-db';
import { listKnowledgeItems } from '@/lib/qke-qul-knowledge';

export const dynamic = 'force-dynamic';

export default async function DivisionsPage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const db = getDb();

  const [initial, countRes, themes] = await Promise.all([
    listKnowledgeItems('divisions', { divisionType: 'juz', limit: 30, offset: 0 }).catch(() => ({
      total: 0,
      items: []
    })),
    db
      .query<{ division_type: string; c: number | string }>(
        'SELECT division_type, COUNT(*) AS c FROM qke_quran_divisions GROUP BY division_type'
      )
      .catch(() => ({ rows: [] })),
    listKnowledgeItems('themes', { publicOnly: true, limit: 100, offset: 0 }).catch(() => ({
      total: 0,
      items: []
    }))
  ]);

  const counts: Record<string, number> = {};
  for (const row of countRes.rows) {
    counts[row.division_type] = Number(row.c ?? 0);
  }

  return (
    <DivisionsExplorer
      locale={locale}
      initialDivisions={initial.items as PublicDivisionItem[]}
      initialTotal={initial.total}
      counts={counts}
      publishedThemes={themes.items as PublicThemeItem[]}
    />
  );
}
