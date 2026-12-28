import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { UserForm } from '@/components/admin/user-form';
import { AccessDeniedCard } from '@/components/shared';
import { getCurrentUser } from '@/lib/qke-current-user';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';

export default async function NewAdminUserPage({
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

  if (!currentUser.permissions.includes('qke.users.manage')) {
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

  return <UserForm locale={locale} mode="create" currentUserId={currentUser.id} />;
}
