import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { AccessDeniedCard } from '@/components/shared';
import { ThemesWorkbench } from '@/components/admin/themes-workbench';
import { getCurrentUser } from '@/lib/qke-current-user';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';

export default async function AdminThemesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect('/' + locale + '/review/morphology/login');
  const currentUser = await getCurrentUser();
  if (!currentUser) redirect('/' + locale + '/review/morphology/login');
  if (!currentUser.permissions.includes('qke.themes.manage') && !currentUser.permissions.includes('qke.themes.review')) {
    return <AccessDeniedCard icon={<ShieldCheck className="size-6"/>} title={locale === 'ar' ? 'صلاحية إدارة الموضوعات مطلوبة' : 'Theme management permission required'} description={locale === 'ar' ? 'هذه الصفحة متاحة للمحررين والمراجعين المخولين فقط.' : 'This workspace is restricted to authorized theme editors and reviewers.'}/>;
  }
  return <ThemesWorkbench locale={locale}/>;
}
