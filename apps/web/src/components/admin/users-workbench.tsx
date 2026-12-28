'use client';

import { useMemo, useState } from 'react';
import {
  Pencil,
  Plus,
  RefreshCw,
  UserCheck,
  UserMinus,
  Users
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  EmptyState,
  PageHeader,
  StatStrip,
  StatusAlert
} from '@/components/shared';

export type ManagedUser = {
  id: string;
  email: string;
  display_name: string;
  status: 'active' | 'disabled';
  role_key: string;
  last_login_at: string | null;
  created_at: string;
};

const ROLE_OPTIONS = ['qke_reviewer', 'qke_senior_reviewer', 'qke_administrator'] as const;

export function UsersWorkbench({
  locale,
  currentUserId,
  initialUsers
}: {
  locale: string;
  currentUserId: string;
  initialUsers: ManagedUser[];
}) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => (ar ? aa : en);

  const [users, setUsers] = useState<ManagedUser[]>(initialUsers);
  const [filter, setFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [message, setMessage] = useState('');

  const roleLabel = (key: string) => {
    if (key === 'qke_administrator') return t('Administrator', 'مسؤول النظام');
    if (key === 'qke_senior_reviewer') return t('Senior reviewer', 'مراجع أول');
    return t('Reviewer', 'مراجع');
  };

  const filtered = useMemo(
    () => (filter === 'all' ? users : users.filter((u) => u.status === filter)),
    [filter, users]
  );

  async function refresh() {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/users', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? t('Could not load users.', 'تعذر تحميل المستخدمين.'));
      setUsers(data.users ?? []);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t('Could not load users.', 'تعذر تحميل المستخدمين.'));
    } finally {
      setBusy(false);
    }
  }

  async function patchUser(userId: string, body: Record<string, unknown>, okText: string) {
    setBusy(true);
    setErrorMsg('');
    setMessage('');
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error ?? t('Could not update account.', 'تعذر تحديث الحساب.'));
        return false;
      }
      const updated = data.user as ManagedUser;
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setMessage(okText);
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Could not update account.', 'تعذر تحديث الحساب.'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const activeCount = users.filter((u) => u.status === 'active').length;
  const adminCount = users.filter((u) => u.status === 'active' && u.role_key === 'qke_administrator').length;

  return (
    <div className="container-shell space-y-5 py-4 sm:space-y-6 sm:py-6 md:py-8">
      <PageHeader
        eyebrow={t('Administration · Access control', 'الإدارة · صلاحيات الوصول')}
        title={t('Users & roles', 'المستخدمون والأدوار')}
        description={t(
          'Manage reviewer, senior reviewer, and administrator accounts inside this single-tenant instance. Disabling an account revokes active sessions immediately.',
          'أدر حسابات المراجعين والمراجعين الأوائل والمسؤولين ضمن هذه النسخة المستقلة. يؤدي تعطيل أي حساب إلى إنهاء جلساته النشطة فوراً.'
        )}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              className="h-10 sm:h-9"
              onClick={() => void refresh()}
              disabled={busy}
            >
              <RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} />
              {t('Refresh', 'تحديث')}
            </Button>
            <Button size="sm" asChild className="h-10 sm:h-9">
              <Link href="/admin/users/new">
                <Plus className="size-4" />
                {t('Add user', 'إضافة مستخدم')}
              </Link>
            </Button>
          </>
        }
      />

      <StatStrip
        locale={locale}
        items={[
          { label: t('Total accounts', 'إجمالي الحسابات'), value: users.length },
          { label: t('Active accounts', 'الحسابات النشطة'), value: activeCount },
          { label: t('Active admins', 'المسؤولون النشطون'), value: adminCount }
        ]}
      />

      {errorMsg && <StatusAlert tone="error">{errorMsg}</StatusAlert>}
      {message && <StatusAlert tone="success">{message}</StatusAlert>}

      <Card className="gap-0 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-2 sm:px-5">
          <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)} dir={ar ? 'rtl' : 'ltr'}>
            <TabsList variant="line" className="border-b-0">
              <TabsTrigger value="all" className="text-xs sm:text-sm">{t('All', 'الكل')}</TabsTrigger>
              <TabsTrigger value="active" className="text-xs sm:text-sm">{t('Active', 'نشط')}</TabsTrigger>
              <TabsTrigger value="disabled" className="text-xs sm:text-sm">{t('Disabled', 'معطّل')}</TabsTrigger>
            </TabsList>
          </Tabs>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {filtered.length} {t('accounts', 'حساب')}
          </span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Users className="size-5 text-muted-foreground" />}
            title={t('No matching accounts.', 'لا توجد حسابات مطابقة.')}
          />
        ) : (
          <>
            <ul className="divide-y divide-border md:hidden">
              {filtered.map((user) => {
                const isSelf = user.id === currentUserId;
                return (
                  <li key={user.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {user.display_name}{' '}
                          {isSelf ? (
                            <span className="text-[11px] font-normal text-muted-foreground">
                              ({t('you', 'أنت')})
                            </span>
                          ) : null}
                        </p>
                        <p className="truncate font-mono text-[11px] text-muted-foreground" dir="ltr">
                          {user.email}
                        </p>
                      </div>
                      <Badge variant={user.status === 'active' ? 'default' : 'outline'} className="shrink-0">
                        {user.status === 'active' ? t('Active', 'نشط') : t('Disabled', 'معطّل')}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{roleLabel(user.role_key)}</span>
                      <span>·</span>
                      <span className="font-mono text-[11px] tabular-nums" dir="ltr">
                        {user.last_login_at ? user.last_login_at.slice(0, 16).replace('T', ' ') : t('Never signed in', 'لم يسجل الدخول بعد')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <Button variant="outline" size="sm" asChild className="h-9 flex-1">
                        <Link href={`/admin/users/${encodeURIComponent(user.id)}`}>
                          <Pencil className="size-3.5" />
                          {t('Manage', 'إدارة الحساب')}
                        </Link>
                      </Button>
                      {user.status === 'active' ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-9"
                          disabled={busy || isSelf}
                          onClick={() =>
                            void patchUser(
                              user.id,
                              { status: 'disabled' },
                              t('Account disabled and sessions revoked.', 'تم تعطيل الحساب وإلغاء جلساته.')
                            )
                          }
                        >
                          <UserMinus className="size-3.5" />
                          {t('Disable', 'تعطيل')}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-9"
                          disabled={busy}
                          onClick={() =>
                            void patchUser(
                              user.id,
                              { status: 'active' },
                              t('Account reactivated.', 'تم تفعيل الحساب.')
                            )
                          }
                        >
                          <UserCheck className="size-3.5" />
                          {t('Enable', 'تفعيل')}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="hidden overflow-x-auto md:block">
              <Table className="min-w-[740px] text-xs">
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead className="px-5">{t('Account', 'الحساب')}</TableHead>
                    <TableHead className="px-4">{t('Role', 'الدور')}</TableHead>
                    <TableHead className="px-4">{t('Status', 'الحالة')}</TableHead>
                    <TableHead className="px-4">{t('Last sign-in', 'آخر دخول')}</TableHead>
                    <TableHead className="px-5 text-end">{t('Actions', 'إجراءات')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((user) => {
                    const isSelf = user.id === currentUserId;
                    return (
                      <TableRow key={user.id}>
                        <TableCell className="px-5 py-3">
                          <Link
                            href={`/admin/users/${encodeURIComponent(user.id)}`}
                            className="group inline-block"
                          >
                            <p className="font-medium text-foreground group-hover:text-primary group-hover:underline">
                              {user.display_name}{' '}
                              {isSelf ? (
                                <span className="text-[11px] font-normal text-muted-foreground">
                                  ({t('you', 'أنت')})
                                </span>
                              ) : null}
                            </p>
                            <p className="font-mono text-[11px] text-muted-foreground" dir="ltr">
                              {user.email}
                            </p>
                          </Link>
                        </TableCell>
                        <TableCell className="px-4 py-3">
                          <Select
                            dir={ar ? 'rtl' : 'ltr'}
                            value={user.role_key}
                            disabled={busy}
                            onValueChange={(value) =>
                              void patchUser(
                                user.id,
                                { roleKey: value },
                                t('Role updated.', 'تم تحديث الدور.')
                              )
                            }
                          >
                            <SelectTrigger
                              aria-label={t(`Role for ${user.email}`, `دور ${user.email}`)}
                              size="sm"
                              className="w-[160px] text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ROLE_OPTIONS.map((rk) => (
                                <SelectItem key={rk} value={rk}>
                                  {roleLabel(rk)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell className="px-4 py-3">
                          <Badge variant={user.status === 'active' ? 'default' : 'outline'}>
                            {user.status === 'active' ? t('Active', 'نشط') : t('Disabled', 'معطّل')}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-4 py-3 font-mono text-[11px] tabular-nums text-muted-foreground" dir="ltr">
                          {user.last_login_at ? user.last_login_at.slice(0, 16).replace('T', ' ') : '—'}
                        </TableCell>
                        <TableCell className="px-5 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <Button variant="outline" size="sm" asChild>
                              <Link href={`/admin/users/${encodeURIComponent(user.id)}`}>
                                <Pencil className="size-3.5" />
                                {t('Manage', 'إدارة')}
                              </Link>
                            </Button>
                            {user.status === 'active' ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy || isSelf}
                                onClick={() =>
                                  void patchUser(
                                    user.id,
                                    { status: 'disabled' },
                                    t('Account disabled and sessions revoked.', 'تم تعطيل الحساب وإلغاء جلساته.')
                                  )
                                }
                              >
                                <UserMinus className="size-3.5" />
                                {t('Disable', 'تعطيل')}
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                onClick={() =>
                                  void patchUser(
                                    user.id,
                                    { status: 'active' },
                                    t('Account reactivated.', 'تم تفعيل الحساب.')
                                  )
                                }
                              >
                                <UserCheck className="size-3.5" />
                                {t('Enable', 'تفعيل')}
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
