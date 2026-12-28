import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { CollectionForm } from '@/components/admin/collection-form';
import { AccessDeniedCard } from '@/components/shared';
import { getCurrentUser } from '@/lib/qke-current-user';
import { getDb } from '@/lib/qke-db';
import { canManageCollections } from '@/lib/qke-patterns';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';

export default async function NewAdminCollectionPage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ar = locale === 'ar';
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

  let hasImportedBatch = true;
  try {
    const db = getDb();
    const res = await db.query<{ id: string }>(
      "SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1"
    );
    const qulRes = await db.query<{ dataset_key: string }>(
      `SELECT dataset_key FROM qke_qul_datasets
       WHERE imported=true AND resource_path='quran-script/uthmani-simple-ayah-by-ayah/uthmani-simple.json.zip' LIMIT 1`
    );
    hasImportedBatch = res.rowCount > 0 || qulRes.rowCount > 0;
  } catch {
    hasImportedBatch = true;
  }

  return <CollectionForm locale={locale} mode="create" hasImportedBatch={hasImportedBatch} />;
}
