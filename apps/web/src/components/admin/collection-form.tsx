'use client';

import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Save,
  Trash2,
  XCircle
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
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog';
import { LabeledField, PageHeader, StatusAlert } from '@/components/shared';
import { formatNumber } from '@/lib/format';
import {
  collectionKindLabel,
  collectionStatusLabel,
  matchingStrategyLabel
} from '@/lib/qke-patterns';
import type { ManagedCollection } from '@/components/admin/collections-workbench';

export type CollectionVersePreview = {
  surah_number: number;
  ayah_number: number;
  match_excerpt: string | null;
  position: number;
};

export type CollectionReviewEventItem = {
  id: string;
  previous_status: string | null;
  new_status: string;
  reviewer_label: string;
  rationale: string;
  created_at: string;
};

export function CollectionForm({
  locale,
  mode,
  hasImportedBatch = true,
  initialCollection,
  verses = [],
  reviewEvents = []
}: {
  locale: string;
  mode: 'create' | 'edit';
  hasImportedBatch?: boolean;
  initialCollection?: ManagedCollection;
  verses?: CollectionVersePreview[];
  reviewEvents?: CollectionReviewEventItem[];
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const BackIcon = ar ? ArrowRight : ArrowLeft;

  const [titleAr, setTitleAr] = useState(initialCollection?.title_ar ?? '');
  const [titleEn, setTitleEn] = useState(initialCollection?.title_en ?? '');
  const [pattern, setPattern] = useState(initialCollection?.pattern_original ?? '');
  const [strategy, setStrategy] = useState<'prefix' | 'suffix' | 'manual'>(
    initialCollection?.matching_strategy === 'prefix' || initialCollection?.matching_strategy === 'suffix'
      ? initialCollection.matching_strategy
      : 'manual'
  );
  const [description, setDescription] = useState(initialCollection?.description ?? '');
  const [reviewStatus, setReviewStatus] = useState(initialCollection?.review_status ?? 'draft');

  const [decisionStatus, setDecisionStatus] = useState<'published' | 'approved' | 'rejected' | 'draft'>('published');
  const [rationale, setRationale] = useState('');
  const [deciding, setDeciding] = useState(false);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!titleAr.trim() || (mode === 'create' && !pattern.trim())) return;
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      if (mode === 'create') {
        const res = await fetch('/api/admin/collections', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'create',
            titleAr: titleAr.trim(),
            titleEn: titleEn.trim(),
            pattern: pattern.trim(),
            strategy,
            description: description.trim()
          }),
          cache: 'no-store'
        });
        const data = (await res.json().catch(() => ({}))) as {
          id?: string;
          verseCount?: number;
          error?: string;
        };
        if (!res.ok) {
          setErrorMsg(data.error ?? (ar ? 'تعذر إنشاء المجموعة.' : 'Could not create collection.'));
          return;
        }
        if (data.id) {
          router.push(`/admin/collections/${encodeURIComponent(data.id)}`);
          router.refresh();
          return;
        }
        router.push('/admin/collections');
        router.refresh();
        return;
      }

      if (!initialCollection) return;
      const res = await fetch(`/api/admin/collections/${encodeURIComponent(initialCollection.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          titleAr: titleAr.trim(),
          titleEn: titleEn.trim(),
          description: description.trim()
        }),
        cache: 'no-store'
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? (ar ? 'تعذر تحديث بيانات المجموعة.' : 'Could not update collection.'));
        return;
      }
      setSuccessMsg(ar ? 'تم حفظ تعديلات المجموعة بنجاح.' : 'Collection details updated.');
      router.refresh();
    } catch {
      setErrorMsg(ar ? 'خطأ في الاتصال بالخادم.' : 'Network error while saving.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDecision(e: FormEvent) {
    e.preventDefault();
    if (!initialCollection) return;
    if (rationale.trim().length < 10) {
      setErrorMsg(
        ar
          ? 'يجب أن يحتوي مبرر قرار المراجعة على 10 أحرف على الأقل.'
          : 'Decision rationale must be at least 10 characters.'
      );
      return;
    }
    setDeciding(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch(
        `/api/admin/collections/${encodeURIComponent(initialCollection.id)}/decision`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reviewStatus: decisionStatus,
            rationale: rationale.trim()
          }),
          cache: 'no-store'
        }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? (ar ? 'تعذر حفظ قرار المراجعة.' : 'Could not record review decision.'));
        return;
      }
      setReviewStatus(decisionStatus);
      setRationale('');
      setSuccessMsg(ar ? 'تم تسجيل قرار المراجعة وتحديث الحالة.' : 'Review decision recorded.');
      router.refresh();
    } catch {
      setErrorMsg(ar ? 'خطأ في الاتصال بالخادم.' : 'Network error while recording decision.');
    } finally {
      setDeciding(false);
    }
  }

  async function handleDelete() {
    if (!initialCollection) return;
    setDeleting(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/admin/collections/${encodeURIComponent(initialCollection.id)}`, {
        method: 'DELETE',
        cache: 'no-store'
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? (ar ? 'تعذر حذف المجموعة.' : 'Could not delete collection.'));
        setDeleteOpen(false);
        return;
      }
      router.push('/admin/collections');
      router.refresh();
    } catch {
      setErrorMsg(ar ? 'خطأ في الاتصال بالخادم.' : 'Network error while deleting.');
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <main dir={ar ? 'rtl' : 'ltr'} className="container-shell space-y-5 py-4 sm:space-y-6 sm:py-6 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" asChild className="-ms-2 gap-1.5 text-muted-foreground">
          <Link href="/admin/collections">
            <BackIcon className="size-4" />
            <span>{ar ? 'العودة إلى مجموعات الأنماط' : 'Back to pattern collections'}</span>
          </Link>
        </Button>
        {mode === 'edit' && initialCollection && (
          <Badge variant={reviewStatus === 'published' || reviewStatus === 'approved' ? 'default' : reviewStatus === 'rejected' ? 'destructive' : 'secondary'}>
            {collectionStatusLabel(reviewStatus, ar)}
          </Badge>
        )}
      </div>

      <PageHeader
        eyebrow={ar ? 'الحوكمة · مجموعات الأنماط القرآنية' : 'Governance · Pattern collections'}
        title={
          mode === 'create'
            ? ar
              ? 'إنشاء مجموعة أنماط جديدة'
              : 'New pattern collection'
            : ar
              ? initialCollection?.title_ar ?? 'تعديل مجموعة أنماط'
              : initialCollection?.title_en || initialCollection?.title_ar || 'Edit pattern collection'
        }
        description={
          mode === 'create'
            ? ar
              ? 'أدخل عبارة النمط القرآني وطريقة المطابقة ليُربط بجميع الآيات المطابقة في الفهرس كمسودة قابلة للمراجعة.'
              : 'Define an Arabic pattern phrase and matching rule to link matching verses as a draft ready for review.'
            : ar
              ? 'حرّر بيانات المجموعة وراجع الآيات المرتبطة وسجّل قرار الاعتماد أو الرفض في صفحة واحدة.'
              : 'Edit metadata, inspect linked verses, and record review decisions in a dedicated full-page view.'
        }
        actions={
          mode === 'edit' && initialCollection ? (
            <div className="flex flex-wrap items-center gap-2">
              {reviewStatus === 'published' && (
                <Button variant="outline" size="sm" asChild className="gap-1.5">
                  <Link href={`/collections/${encodeURIComponent(initialCollection.id)}`}>
                    <ExternalLink className="size-3.5" />
                    <span>{ar ? 'عرض الصفحة العامة' : 'View public page'}</span>
                  </Link>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 className="size-4" />
                <span>{ar ? 'حذف' : 'Delete'}</span>
              </Button>
            </div>
          ) : null
        }
      />

      {!hasImportedBatch && mode === 'create' && (
        <StatusAlert
          tone="info"
          title={ar ? 'بيانات المصحف غير متاحة حالياً' : 'Quran text seed required'}
        >
          {ar
            ? 'لا يمكن إنشاء مجموعات مطابقة جديدة حتى تكتمل فهرسة نصوص المصحف.'
            : 'Pattern matching requires the imported Quran text dataset.'}
        </StatusAlert>
      )}

      {errorMsg && <StatusAlert tone="error">{errorMsg}</StatusAlert>}
      {successMsg && <StatusAlert tone="success">{successMsg}</StatusAlert>}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px] lg:items-start">
        <div className="space-y-5">
          <form onSubmit={(e) => void handleSave(e)}>
            <Card className="p-4 sm:p-6">
              <CardHeader className="p-0 pb-4">
                <CardTitle className="text-base">
                  {mode === 'create'
                    ? ar
                      ? 'تعريف النمط والمجموعة'
                      : 'Pattern & collection details'
                    : ar
                      ? 'تعديل البيانات الأساسية'
                      : 'Edit collection metadata'}
                </CardTitle>
                <CardDescription className="text-xs">
                  {ar
                    ? 'العنوان العربي مطلوب. يتم حفظ المجموعات الجديدة بحالة مسودة حتى اعتمادها.'
                    : 'Arabic title is required. New collections start as drafts until reviewed.'}
                </CardDescription>
              </CardHeader>
              <Separator className="mb-5" />
              <CardContent className="space-y-4 p-0">
                <div className="grid gap-4 sm:grid-cols-2">
                  <LabeledField htmlFor="col-title-ar" label={ar ? 'العنوان بالعربية *' : 'Arabic title *'}>
                    <Input
                      id="col-title-ar"
                      dir="rtl"
                      required
                      maxLength={160}
                      value={titleAr}
                      onChange={(e) => setTitleAr(e.target.value)}
                      placeholder={ar ? 'مثال: آيات النداء بيا أيها الذين آمنوا' : 'Arabic title'}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="col-title-en" label={ar ? 'العنوان بالإنجليزية (اختياري)' : 'English title (optional)'}>
                    <Input
                      id="col-title-en"
                      dir="ltr"
                      maxLength={160}
                      value={titleEn}
                      onChange={(e) => setTitleEn(e.target.value)}
                      placeholder="Optional English title"
                    />
                  </LabeledField>
                </div>

                {mode === 'create' ? (
                  <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
                    <LabeledField htmlFor="col-pattern" label={ar ? 'نص النمط القرآني *' : 'Arabic pattern text *'}>
                      <Input
                        id="col-pattern"
                        dir="rtl"
                        required
                        maxLength={240}
                        value={pattern}
                        onChange={(e) => setPattern(e.target.value)}
                        placeholder="يا أيها الذين آمنوا"
                      />
                    </LabeledField>
                    <LabeledField htmlFor="col-strategy" label={ar ? 'طريقة المطابقة' : 'Match mode'}>
                      <Select
                        dir={ar ? 'rtl' : 'ltr'}
                        value={strategy}
                        onValueChange={(v) => setStrategy(v as 'prefix' | 'suffix' | 'manual')}
                      >
                        <SelectTrigger id="col-strategy" className="h-10 w-full md:h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="prefix">{ar ? 'بداية الآية (فواتح)' : 'Opening (prefix)'}</SelectItem>
                          <SelectItem value="suffix">{ar ? 'نهاية الآية (خواتيم)' : 'Ending (suffix)'}</SelectItem>
                          <SelectItem value="manual">{ar ? 'يحتوي العبارة' : 'Contains phrase'}</SelectItem>
                        </SelectContent>
                      </Select>
                    </LabeledField>
                  </div>
                ) : (
                  <div className="rounded-[var(--radius)] border border-border bg-muted/40 p-3.5 text-sm">
                    <div className="text-xs text-muted-foreground">
                      {ar ? 'نص النمط المرجعي (للقراءة فقط)' : 'Reference pattern (read-only)'}
                    </div>
                    <div className="quran-text mt-1 text-lg text-foreground" dir="rtl">
                      {initialCollection?.pattern_original}
                    </div>
                  </div>
                )}

                <LabeledField htmlFor="col-desc" label={ar ? 'وصف المجموعة (اختياري)' : 'Description (optional)'}>
                  <Textarea
                    id="col-desc"
                    rows={4}
                    maxLength={500}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </LabeledField>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <Button
                    type="submit"
                    disabled={saving || (mode === 'create' && !hasImportedBatch)}
                    className="h-10 gap-1.5 md:h-9"
                  >
                    {saving ? <Spinner className="size-4" /> : <Save className="size-4" />}
                    <span>
                      {mode === 'create'
                        ? ar
                          ? 'إنشاء مسودة المجموعة'
                          : 'Create draft collection'
                        : ar
                          ? 'حفظ التعديلات'
                          : 'Save changes'}
                    </span>
                  </Button>
                  <Button type="button" variant="outline" asChild className="h-10 md:h-9">
                    <Link href="/admin/collections">{ar ? 'إلغاء' : 'Cancel'}</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>

          {mode === 'edit' && (
            <Card className="p-4 sm:p-6">
              <CardHeader className="p-0 pb-4">
                <CardTitle className="text-base">
                  {ar ? 'الآيات المرتبطة (معاينة)' : 'Matched verses preview'}
                </CardTitle>
                <CardDescription className="text-xs tabular-nums">
                  {ar
                    ? `عرض ${formatNumber(verses.length)} من أصل ${formatNumber(initialCollection?.verse_count ?? 0)} آية`
                    : `Showing ${formatNumber(verses.length)} of ${formatNumber(initialCollection?.verse_count ?? 0)} linked verses`}
                </CardDescription>
              </CardHeader>
              <Separator className="mb-4" />
              {verses.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {ar ? 'لا توجد آيات مرتبطة بعد.' : 'No matched verses yet.'}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {verses.map((v) => (
                    <li key={`${v.surah_number}:${v.ayah_number}-${v.position}`} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <Link
                          href={`/quran?surah=${v.surah_number}&ayah=${v.ayah_number}`}
                          className="font-mono tabular-nums text-primary hover:underline"
                          dir="ltr"
                        >
                          {v.surah_number}:{v.ayah_number}
                        </Link>
                        <span className="font-mono tabular-nums">#{v.position}</span>
                      </div>
                      {v.match_excerpt && (
                        <p className="quran-text mt-1 text-base leading-loose text-foreground" dir="rtl">
                          {v.match_excerpt}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        {mode === 'edit' && initialCollection && (
          <div className="space-y-4 lg:sticky lg:top-[68px]">
            <Card className="p-4 sm:p-5">
              <CardHeader className="p-0 pb-3">
                <CardTitle className="text-sm">{ar ? 'ملخص التصنيف' : 'Classification summary'}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 p-0 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">{ar ? 'النوع' : 'Kind'}</span>
                  <span className="font-medium text-foreground">
                    {collectionKindLabel(initialCollection.collection_kind, ar)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">{ar ? 'المطابقة' : 'Strategy'}</span>
                  <span className="font-medium text-foreground">
                    {matchingStrategyLabel(initialCollection.matching_strategy, ar)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">{ar ? 'الآيات المرتبطة' : 'Matched verses'}</span>
                  <span className="font-mono tabular-nums text-foreground">
                    {formatNumber(initialCollection.verse_count)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">{ar ? 'المعرّف' : 'Slug'}</span>
                  <span className="truncate font-mono text-[11px] text-muted-foreground" dir="ltr">
                    {initialCollection.slug}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card className="p-4 sm:p-5">
              <CardHeader className="p-0 pb-3">
                <CardTitle className="text-sm">{ar ? 'تسجيل قرار المراجعة' : 'Record review decision'}</CardTitle>
                <CardDescription className="text-xs">
                  {ar ? 'يُسجّل القرار مع المبرر في سجل التدقيق الدائم.' : 'Appends an immutable audit event with rationale.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <form onSubmit={(e) => void handleDecision(e)} className="space-y-3">
                  <Select
                    dir={ar ? 'rtl' : 'ltr'}
                    value={decisionStatus}
                    onValueChange={(v) => setDecisionStatus(v as typeof decisionStatus)}
                  >
                    <SelectTrigger className="h-10 w-full md:h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="published">{ar ? 'نشر عام (published)' : 'Publish (published)'}</SelectItem>
                      <SelectItem value="approved">{ar ? 'اعتماد (approved)' : 'Approve (approved)'}</SelectItem>
                      <SelectItem value="draft">{ar ? 'إرجاع كمسودة (draft)' : 'Return to draft'}</SelectItem>
                      <SelectItem value="rejected">{ar ? 'رفض (rejected)' : 'Reject (rejected)'}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Textarea
                    rows={3}
                    required
                    minLength={10}
                    value={rationale}
                    onChange={(e) => setRationale(e.target.value)}
                    placeholder={ar ? 'مبرر القرار (10 أحرف على الأقل)…' : 'Decision rationale (min 10 chars)…'}
                  />
                  <Button type="submit" disabled={deciding || rationale.trim().length < 10} className="h-10 w-full gap-1.5 md:h-9">
                    {deciding ? (
                      <Spinner className="size-4" />
                    ) : decisionStatus === 'rejected' ? (
                      <XCircle className="size-4" />
                    ) : (
                      <CheckCircle2 className="size-4" />
                    )}
                    <span>{ar ? 'حفظ قرار المراجعة' : 'Save decision'}</span>
                  </Button>
                </form>
              </CardContent>
            </Card>

            {reviewEvents.length > 0 && (
              <Card className="p-4 sm:p-5">
                <CardHeader className="p-0 pb-3">
                  <CardTitle className="text-sm">{ar ? 'سجل المراجعة' : 'Review history'}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 p-0 text-xs">
                  {reviewEvents.slice(0, 8).map((ev) => (
                    <div key={ev.id} className="space-y-0.5 border-b border-border pb-2 last:border-b-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-foreground">{collectionStatusLabel(ev.new_status, ar)}</span>
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground" dir="ltr">
                          {ev.created_at.slice(0, 10)}
                        </span>
                      </div>
                      <p className="text-muted-foreground">{ev.rationale}</p>
                      <p className="text-[11px] text-muted-foreground/80">{ev.reviewer_label}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent dir={ar ? 'rtl' : 'ltr'}>
          <AlertDialogHeader>
            <AlertDialogTitle>{ar ? 'تأكيد حذف المجموعة' : 'Confirm collection deletion'}</AlertDialogTitle>
            <AlertDialogDescription>
              {ar
                ? 'لا يمكن حذف المجموعات التي لديها سجل مراجعة دائم أو مجموعات فرعية تابعة.'
                : 'Collections with immutable review history or child groups cannot be deleted.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{ar ? 'إلغاء' : 'Cancel'}</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleDelete();
              }}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleting ? <Spinner className="size-4" /> : null}
              <span>{ar ? 'حذف نهائي' : 'Delete permanently'}</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
