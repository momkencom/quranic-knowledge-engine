import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { KnowledgeRecordForm } from '@/components/admin/knowledge-record-form';
import { AccessDeniedCard } from '@/components/shared';
import { getCurrentUser } from '@/lib/qke-current-user';
import { canManageKnowledge, isKnowledgeResource } from '@/lib/qke-qul-knowledge';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';

export default async function NewKnowledgeRecordPage({
  params
}: {
  params: Promise<{ locale: string; resource: string }>;
}) {
  const { locale, resource } = await params;
  const ar = locale === 'ar';
  if (!isKnowledgeResource(resource)) notFound();

  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect(`/${locale}/review/morphology/login`);

  const currentUser = await getCurrentUser();
  if (!currentUser) redirect(`/${locale}/review/morphology/login`);

  if (!canManageKnowledge(currentUser.permissions)) {
    return (
      <AccessDeniedCard
        icon={<ShieldCheck className="size-6" />}
        title={ar ? 'صلاحية إدارة البيانات مطلوبة' : 'Dataset management permission required'}
        description={
          ar
            ? 'هذه الصفحة متاحة للمديرين والمراجعين المخوّلين فقط.'
            : 'This page is restricted to authorized administrators and senior reviewers.'
        }
      />
    );
  }

  return <KnowledgeRecordForm locale={locale} resource={resource} mode="create" />;
}
