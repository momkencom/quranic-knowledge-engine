import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { UserForm } from '@/components/admin/user-form';
import type { ManagedUser } from '@/components/admin/users-workbench';
import { AccessDeniedCard } from '@/components/shared';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

export default async function EditAdminUserPage({
  params
}: {
  params: Promise<{ locale: string; userId: string }>;
}) {
  const { locale, userId } = await params;
  const ar = locale === 'ar';
  if (!isUuid(userId)) notFound();

  const token = (await cookies()).get('qke_reviewer_session')?.value;
  if (!token) redirect(`/${locale}/review/morphology/login`);

  const res = await fetch(`${API}/v1/admin/users`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store'
  });

  if (res.status === 401) redirect(`/${locale}/review/morphology/login`);
  if (res.status === 403) {
    return (
      <AccessDeniedCard
        icon={<ShieldCheck className="size-6" />}
        title={ar ? 'صلاحية مدير النظام مطلوبة' : 'Administrator permission required'}
        description={
          ar
            ? 'هذه الصفحة متاحة فقط للحسابات التي تحمل صلاحية إدارة المستخدمين.'
            : 'This page is restricted to accounts with user management permission.'
        }
      />
    );
  }
  if (!res.ok) notFound();

  const result = (await res.json()) as {
    currentUserId: string;
    users: ManagedUser[];
  };
  const target = (result.users ?? []).find((u) => u.id === userId);
  if (!target) notFound();

  return (
    <UserForm
      locale={locale}
      mode="edit"
      currentUserId={result.currentUserId}
      initialUser={target}
    />
  );
}
