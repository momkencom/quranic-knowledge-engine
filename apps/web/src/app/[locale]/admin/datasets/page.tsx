import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import {
  DatasetsCrudWorkbench,
  type KnowledgeSummary,
  type QulDatasetRow
} from '@/components/admin/datasets-crud-workbench';
import { AccessDeniedCard, StatusAlert } from '@/components/shared';
import { getCurrentUser } from '@/lib/qke-current-user';
import {
  canManageKnowledge,
  getKnowledgeSummary,
  listQulDatasets
} from '@/lib/qke-qul-knowledge';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';

export default async function AdminDatasetsPage({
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

  if (!canManageKnowledge(currentUser.permissions)) {
    return (
      <AccessDeniedCard
        icon={<ShieldCheck className="size-6" />}
        title={ar ? 'صلاحية إدارة حزم البيانات مطلوبة' : 'Dataset management permission required'}
        description={
          ar
            ? 'هذه الصفحة متاحة للمديرين أو المراجعين المخوّلين بإدارة مجموعات بيانات QUL والمعرفة القرآنية.'
            : 'This workspace is restricted to administrators and senior reviewers authorized to manage QUL datasets and knowledge records.'
        }
      />
    );
  }

  let summary: KnowledgeSummary;
  let datasets: QulDatasetRow[];
  try {
    [summary, datasets] = await Promise.all([getKnowledgeSummary(), listQulDatasets()]);
  } catch {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر تحميل بيانات حزم QUL.' : 'Could not load QUL datasets.'}
          className="mx-auto max-w-xl"
        />
      </main>
    );
  }

  return (
    <Suspense fallback={<div className="container-shell py-12 text-sm text-muted-foreground">{ar ? 'جاري التحميل…' : 'Loading…'}</div>}>
      <DatasetsCrudWorkbench
        locale={locale}
        initialSummary={summary}
        initialDatasets={datasets}
      />
    </Suspense>
  );
}
