'use client';

import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  KeyRound,
  Save,
  UserCheck,
  UserMinus
} from 'lucide-react';
import { Link, useRouter } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import { LabeledField, PageHeader, StatusAlert } from '@/components/shared';
import type { ManagedUser } from '@/components/admin/users-workbench';

const ROLE_OPTIONS = ['qke_reviewer', 'qke_senior_reviewer', 'qke_administrator'] as const;

export function UserForm({
  locale,
  mode,
  currentUserId,
  initialUser
}: {
  locale: string;
  mode: 'create' | 'edit';
  currentUserId?: string;
  initialUser?: ManagedUser;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const BackIcon = ar ? ArrowRight : ArrowLeft;
  const isSelf = mode === 'edit' && initialUser?.id === currentUserId;

  const [displayName, setDisplayName] = useState(initialUser?.display_name ?? '');
  const [email, setEmail] = useState(initialUser?.email ?? '');
  const [roleKey, setRoleKey] = useState<(typeof ROLE_OPTIONS)[number]>(
    (ROLE_OPTIONS as readonly string[]).includes(initialUser?.role_key ?? '')
      ? (initialUser!.role_key as (typeof ROLE_OPTIONS)[number])
      : 'qke_reviewer'
  );
  const [status, setStatus] = useState<'active' | 'disabled'>(initialUser?.status ?? 'active');
  const [password, setPassword] = useState('');
  const [resetPassword, setResetPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const roleLabel = (key: string) => {
    if (key === 'qke_administrator') return ar ? 'مسؤول النظام' : 'Administrator';
    if (key === 'qke_senior_reviewer') return ar ? 'مراجع أول' : 'Senior reviewer';
    return ar ? 'مراجع' : 'Reviewer';
  };

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      if (mode === 'create') {
        const res = await fetch('/api/admin/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            displayName: displayName.trim(),
            email: email.trim(),
            roleKey,
            password
          })
        });
        const data = (await res.json().catch(() => ({}))) as { user?: ManagedUser; error?: string };
        if (!res.ok) {
          setErrorMsg(data.error ?? (ar ? 'تعذر إنشاء الحساب.' : 'Could not create account.'));
          return;
        }
        if (data.user?.id) {
          router.push(`/admin/users/${encodeURIComponent(data.user.id)}`);
          router.refresh();
          return;
        }
        router.push('/admin/users');
        router.refresh();
        return;
      }

      if (!initialUser) return;
      const res = await fetch(`/api/admin/users/${encodeURIComponent(initialUser.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roleKey, status })
      });
      const data = (await res.json().catch(() => ({}))) as { user?: ManagedUser; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? (ar ? 'تعذر تحديث الحساب.' : 'Could not update account.'));
        return;
      }
      setSuccessMsg(ar ? 'تم حفظ تعديلات الحساب والصلاحيات بنجاح.' : 'Account settings updated.');
      router.refresh();
    } catch {
      setErrorMsg(ar ? 'خطأ في الاتصال بالخادم.' : 'Network error while saving.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordReset(e: FormEvent) {
    e.preventDefault();
    if (!initialUser) return;
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(initialUser.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: resetPassword })
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? (ar ? 'تعذر إعادة تعيين كلمة المرور.' : 'Could not reset password.'));
        return;
      }
      setResetPassword('');
      setSuccessMsg(
        ar
          ? 'تمت إعادة تعيين كلمة المرور وإلغاء الجلسات النشطة فوراً.'
          : 'Password reset and active sessions revoked.'
      );
    } catch {
      setErrorMsg(ar ? 'خطأ في الاتصال بالخادم.' : 'Network error while resetting password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main dir={ar ? 'rtl' : 'ltr'} className="container-shell space-y-5 py-4 sm:space-y-6 sm:py-6 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" asChild className="-ms-2 gap-1.5 text-muted-foreground">
          <Link href="/admin/users">
            <BackIcon className="size-4" />
            <span>{ar ? 'العودة إلى المستخدمين والأدوار' : 'Back to users & roles'}</span>
          </Link>
        </Button>
        {mode === 'edit' && initialUser && (
          <Badge variant={status === 'active' ? 'default' : 'outline'}>
            {status === 'active' ? (ar ? 'نشط' : 'Active') : ar ? 'معطّل' : 'Disabled'}
          </Badge>
        )}
      </div>

      <PageHeader
        eyebrow={ar ? 'الإدارة · صلاحيات الوصول' : 'Administration · Access control'}
        title={
          mode === 'create'
            ? ar
              ? 'إضافة مستخدم جديد'
              : 'New user account'
            : initialUser?.display_name ?? (ar ? 'إدارة الحساب' : 'Manage account')
        }
        description={
          mode === 'create'
            ? ar
              ? 'أنشئ حساب مراجع أو مراجع أول أو مسؤول داخل النسخة المستقلة.'
              : 'Provision a reviewer, senior reviewer, or administrator inside this single-tenant instance.'
            : ar
              ? 'حدّث الدور وحالة الحساب وأعد تعيين كلمة المرور في صفحة مخصصة.'
              : 'Update role, toggle status, or reset password on a dedicated account page.'
        }
      />

      {errorMsg && <StatusAlert tone="error">{errorMsg}</StatusAlert>}
      {successMsg && <StatusAlert tone="success">{successMsg}</StatusAlert>}

      <div className="grid gap-5 lg:grid-cols-[1fr_320px] lg:items-start">
        <div className="space-y-5">
          <form onSubmit={(e) => void handleSubmit(e)}>
            <Card className="p-4 sm:p-6">
              <CardHeader className="p-0 pb-4">
                <CardTitle className="text-base">
                  {mode === 'create'
                    ? ar
                      ? 'بيانات الحساب الجديد'
                      : 'Account details'
                    : ar
                      ? 'الدور وحالة الحساب'
                      : 'Role & account status'}
                </CardTitle>
                <CardDescription className="text-xs">
                  {ar
                    ? 'يؤدي تعطيل الحساب إلى إنهاء جميع الجلسات النشطة فوراً.'
                    : 'Disabling an account immediately revokes all active sessions.'}
                </CardDescription>
              </CardHeader>
              <Separator className="mb-5" />
              <CardContent className="space-y-4 p-0">
                <div className="grid gap-4 sm:grid-cols-2">
                  <LabeledField htmlFor="user-name" label={ar ? 'الاسم الكامل' : 'Full name'}>
                    <Input
                      id="user-name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      disabled={mode === 'edit'}
                      minLength={2}
                      maxLength={120}
                      required={mode === 'create'}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="user-email" label={ar ? 'البريد الإلكتروني' : 'Email address'}>
                    <Input
                      id="user-email"
                      type="email"
                      dir="ltr"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={mode === 'edit'}
                      required={mode === 'create'}
                    />
                  </LabeledField>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <LabeledField htmlFor="user-role" label={ar ? 'الدور والصلاحية' : 'Role'}>
                    <Select
                      dir={ar ? 'rtl' : 'ltr'}
                      value={roleKey}
                      onValueChange={(v) => setRoleKey(v as (typeof ROLE_OPTIONS)[number])}
                    >
                      <SelectTrigger id="user-role" className="h-10 w-full md:h-9">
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
                  </LabeledField>

                  {mode === 'create' ? (
                    <LabeledField
                      htmlFor="user-pass"
                      label={ar ? 'كلمة مرور مؤقتة (12 حرفاً على الأقل)' : 'Temporary password (min 12 chars)'}
                    >
                      <Input
                        id="user-pass"
                        type="password"
                        dir="ltr"
                        minLength={12}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </LabeledField>
                  ) : (
                    <LabeledField htmlFor="user-status" label={ar ? 'حالة الحساب' : 'Account status'}>
                      <Select
                        dir={ar ? 'rtl' : 'ltr'}
                        value={status}
                        disabled={isSelf}
                        onValueChange={(v) => setStatus(v as 'active' | 'disabled')}
                      >
                        <SelectTrigger id="user-status" className="h-10 w-full md:h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="active">{ar ? 'نشط' : 'Active'}</SelectItem>
                          <SelectItem value="disabled">{ar ? 'معطّل' : 'Disabled'}</SelectItem>
                        </SelectContent>
                      </Select>
                    </LabeledField>
                  )}
                </div>

                {isSelf && (
                  <p className="text-xs text-muted-foreground">
                    {ar
                      ? 'لا يمكنك تعطيل حسابك النشط حالياً.'
                      : 'You cannot disable your own currently active account.'}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <Button type="submit" disabled={busy} className="h-10 gap-1.5 md:h-9">
                    {busy ? <Spinner className="size-4" /> : <Save className="size-4" />}
                    <span>
                      {mode === 'create'
                        ? ar
                          ? 'إنشاء الحساب'
                          : 'Create account'
                        : ar
                          ? 'حفظ التغييرات'
                          : 'Save changes'}
                    </span>
                  </Button>
                  <Button type="button" variant="outline" asChild className="h-10 md:h-9">
                    <Link href="/admin/users">{ar ? 'إلغاء' : 'Cancel'}</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>

          {mode === 'edit' && initialUser && (
            <form onSubmit={(e) => void handlePasswordReset(e)}>
              <Card className="p-4 sm:p-6">
                <CardHeader className="p-0 pb-4">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <KeyRound className="size-4 text-primary" />
                    <span>{ar ? 'إعادة تعيين كلمة المرور' : 'Reset password'}</span>
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {ar
                      ? 'تعيين كلمة مرور جديدة يلغي جميع الجلسات النشطة لهذا الحساب فوراً.'
                      : 'Setting a new password immediately invalidates all active sessions for this user.'}
                  </CardDescription>
                </CardHeader>
                <Separator className="mb-5" />
                <CardContent className="flex flex-col gap-3 p-0 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <LabeledField
                      htmlFor="reset-pass"
                      label={ar ? 'كلمة المرور الجديدة (12 حرفاً على الأقل)' : 'New password (min 12 chars)'}
                    >
                      <Input
                        id="reset-pass"
                        type="password"
                        dir="ltr"
                        minLength={12}
                        required
                        value={resetPassword}
                        onChange={(e) => setResetPassword(e.target.value)}
                      />
                    </LabeledField>
                  </div>
                  <Button type="submit" variant="outline" disabled={busy} className="h-10 shrink-0 md:h-9">
                    {ar ? 'تحديث كلمة المرور' : 'Update password'}
                  </Button>
                </CardContent>
              </Card>
            </form>
          )}
        </div>

        {mode === 'edit' && initialUser && (
          <Card className="p-4 sm:p-5 lg:sticky lg:top-[68px]">
            <CardHeader className="p-0 pb-3">
              <CardTitle className="text-sm">{ar ? 'معلومات الحساب' : 'Account metadata'}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 p-0 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{ar ? 'الحالة' : 'Status'}</span>
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  {status === 'active' ? (
                    <>
                      <UserCheck className="size-3.5 text-primary" />
                      {ar ? 'نشط' : 'Active'}
                    </>
                  ) : (
                    <>
                      <UserMinus className="size-3.5 text-muted-foreground" />
                      {ar ? 'معطّل' : 'Disabled'}
                    </>
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{ar ? 'آخر دخول' : 'Last sign-in'}</span>
                <span className="font-mono tabular-nums text-foreground" dir="ltr">
                  {initialUser.last_login_at ? initialUser.last_login_at.slice(0, 16).replace('T', ' ') : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{ar ? 'تاريخ الإنشاء' : 'Created'}</span>
                <span className="font-mono tabular-nums text-foreground" dir="ltr">
                  {initialUser.created_at ? initialUser.created_at.slice(0, 10) : '—'}
                </span>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}
