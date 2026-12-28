import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import {
  CollectionForm,
  type CollectionReviewEventItem,
  type CollectionVersePreview
} from '@/components/admin/collection-form';
import type { ManagedCollection } from '@/components/admin/collections-workbench';
import { AccessDeniedCard } from '@/components/shared';
import { getCurrentUser } from '@/lib/qke-current-user';
import { getDb } from '@/lib/qke-db';
import { canManageCollections } from '@/lib/qke-patterns';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

export default async function EditAdminCollectionPage({
  params
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const ar = locale === 'ar';
  if (!isUuid(id)) notFound();

  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect(`/${locale}/review/morphology/login`);

  const currentUser = await getCurrentUser();
  if (!currentUser) redirect(`/${locale}/review/morphology/login`);

  if (!canManageCollections(currentUser.permissions)) {
    return (
      <AccessDeniedCard
        icon={<ShieldCheck className="size-6" />}
        title={ar ? 'صلاحية إدارة الأنماط مطلوبة' : 'Pattern curation permission required'}
        description={
          ar
            ? 'هذه الصفحة متاحة فقط للمديرين أو المراجعين المخوّلين بتنظيم مجموعات الأنماط.'
            : 'This page is restricted to authorized pattern curators and administrators.'
        }
      />
    );
  }

  const db = getDb();
  const [colRes, versesRes, qulVersesRes, eventsRes] = await Promise.all([
    db.query<Record<string, unknown>>(
      `WITH verse_links AS (
         SELECT collection_id FROM qke_pattern_collection_verses
         UNION ALL SELECT collection_id FROM qke_pattern_collection_qul_verses
       ), verse_counts AS (
         SELECT collection_id,COUNT(*) AS verse_count FROM verse_links GROUP BY collection_id
       )
       SELECT pc.id,pc.slug,pc.title_ar,pc.title_en,pc.description,
              pc.collection_kind,pc.matching_strategy,pc.pattern_original,
              pc.pattern_normalized,pc.token_count,pc.generation_method,pc.review_status,
              pc.parent_collection_id,parent.title_ar AS parent_title_ar,
              COALESCE(vc.verse_count,0) AS verse_count
       FROM qke_pattern_collections pc
       LEFT JOIN verse_counts vc ON vc.collection_id=pc.id
       LEFT JOIN qke_pattern_collections parent ON parent.id=pc.parent_collection_id
       WHERE pc.id = $1 LIMIT 1`,
      [id]
    ),
    db.query<CollectionVersePreview>(
      `SELECT surah_number, ayah_number, match_excerpt, position
       FROM qke_pattern_collection_verses
       WHERE collection_id = $1
       ORDER BY position ASC LIMIT 40`,
      [id]
    ).catch(() => ({ rows: [] as CollectionVersePreview[] })),
    db.query<CollectionVersePreview>(
      `SELECT surah_number, ayah_number, match_excerpt, position
       FROM qke_pattern_collection_qul_verses
       WHERE collection_id = $1
       ORDER BY position ASC LIMIT 40`,
      [id]
    ).catch(() => ({ rows: [] as CollectionVersePreview[] })),
    db.query<CollectionReviewEventItem>(
      `SELECT id, previous_status, new_status, reviewer_label, rationale, created_at
       FROM qke_pattern_collection_review_events
       WHERE collection_id = $1
       ORDER BY created_at DESC LIMIT 20`,
      [id]
    ).catch(() => ({ rows: [] as CollectionReviewEventItem[] }))
  ]);

  const raw = colRes.rows[0];
  if (!raw) notFound();

  const collection: ManagedCollection = {
    ...(raw as unknown as ManagedCollection),
    verse_count: Number((raw as { verse_count?: number | string }).verse_count ?? 0)
  };

  const verses = qulVersesRes.rows.length > 0 ? qulVersesRes.rows : versesRes.rows;

  return (
    <CollectionForm
      locale={locale}
      mode="edit"
      initialCollection={collection}
      verses={verses}
      reviewEvents={eventsRes.rows}
    />
  );
}
