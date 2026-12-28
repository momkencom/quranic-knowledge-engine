import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { SettingsWorkbench } from '@/components/admin/settings-workbench';
import { AccessDeniedCard, StatusAlert } from '@/components/shared';
import { getCurrentUser } from '@/lib/qke-current-user';
import { canManageMcp } from '@/lib/qke-mcp-access';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';
import { listAdminSettings } from '@/lib/qke-settings';

export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage({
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

  if (!canManageMcp(currentUser.permissions)) {
    return (
      <AccessDeniedCard
        icon={<ShieldCheck className="size-6" />}
        title={ar ? 'صلاحية إدارة الإعدادات مطلوبة' : 'System configuration permission required'}
        description={
          ar
            ? 'هذه الصفحة مخصصة للمديرين المخوّلين بإدارة تهيئة النظام والوصول وإعدادات المنصة.'
            : 'This console is restricted to administrators authorized to manage system settings and governance configurations.'
        }
      />
    );
  }

  try {
    const data = await listAdminSettings();
    return (
      <SettingsWorkbench
        locale={locale}
        initialSettings={data.settings}
        initialEvents={data.events}
        initialDiagnostics={data.diagnostics}
      />
    );
  } catch {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر تحميل إعدادات النظام.' : 'Could not load system configurations.'}
          className="mx-auto max-w-xl"
        />
      </main>
    );
  }
}
