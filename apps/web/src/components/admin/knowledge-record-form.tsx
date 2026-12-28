'use client';

import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  ExternalLink,
  Save,
  Trash2
} from 'lucide-react';
import { Link, useRouter } from '@/i18n/navigation';
import { LabeledField, PageHeader, StatusAlert } from '@/components/shared';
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
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import type { KnowledgeResource } from '@/lib/qke-qul-knowledge';

export type KnowledgeRecordData = Record<string, unknown> & { id: string };

const RESOURCE_LABELS: Record<KnowledgeResource, { ar: string; en: string; singleAr: string; singleEn: string }> = {
  topics: { ar: 'الموضوعات', en: 'Topics', singleAr: 'موضوع', singleEn: 'topic' },
  similar: { ar: 'الآيات المتشابهة', en: 'Similar Ayahs', singleAr: 'زوج آيات متشابهة', singleEn: 'similar pair' },
  mutashabihat: { ar: 'المتشابهات', en: 'Mutashabihat', singleAr: 'عبارة متشابهة', singleEn: 'mutashabihat phrase' },
  divisions: { ar: 'التقسيمات القرآنية', en: 'Divisions', singleAr: 'تقسيم', singleEn: 'division' },
  themes: { ar: 'المحاور التحريرية', en: 'Editorial Themes', singleAr: 'محور تحريري', singleEn: 'editorial theme' }
};

function defaultFormFor(resource: KnowledgeResource): Record<string, unknown> {
  if (resource === 'topics') {
    return {
      nameEn: '',
      nameAr: '',
      descriptionClean: '',
      wikiLink: '',
      isThematic: true,
      isOntology: false,
      ayahsText: '',
      status: 'published'
    };
  }
  if (resource === 'similar') {
    return {
      verseKey: '1:1',
      matchedAyahKey: '27:30',
      matchedWordsCount: 4,
      coverage: 100,
      score: 100,
      status: 'published'
    };
  }
  if (resource === 'mutashabihat') {
    return {
      phraseKey: '',
      sourceVerseKey: '2:25',
      wordFrom: 1,
      wordTo: 4,
      surahsCount: 1,
      ayahsCount: 2,
      occurrencesCount: 2,
      labelAr: '',
      notes: '',
      status: 'published'
    };
  }
  if (resource === 'divisions') {
    return {
      divisionType: 'juz',
      divisionNumber: 1,
      surahRukuNumber: '',
      sajdahType: '',
      versesCount: 1,
      firstVerseKey: '1:1',
      lastVerseKey: '1:7',
      notes: ''
    };
  }
  return {
    themeText: '',
    surahNumber: 1,
    ayahFrom: 1,
    ayahTo: 7,
    keywords: '',
    notes: '',
    status: 'draft'
  };
}

function recordToForm(resource: KnowledgeResource, row: KnowledgeRecordData): Record<string, unknown> {
  if (resource === 'topics') {
    const ayahs = Array.isArray(row.ayahs) ? row.ayahs.map(String) : [];
    return {
      nameEn: String(row.nameEn ?? ''),
      nameAr: String(row.nameAr ?? ''),
      descriptionClean: String(row.descriptionClean ?? ''),
      wikiLink: String(row.wikiLink ?? ''),
      isThematic: Boolean(row.isThematic),
      isOntology: Boolean(row.isOntology),
      ayahsText: ayahs.join(', '),
      status: String(row.status ?? 'published')
    };
  }
  if (resource === 'similar') {
    return {
      verseKey: String(row.verseKey ?? ''),
      matchedAyahKey: String(row.matchedAyahKey ?? ''),
      matchedWordsCount: Number(row.matchedWordsCount ?? 1),
      coverage: Number(row.coverage ?? 50),
      score: Number(row.score ?? 50),
      status: String(row.status ?? 'published')
    };
  }
  if (resource === 'mutashabihat') {
    return {
      phraseKey: String(row.phraseKey ?? ''),
      sourceVerseKey: String(row.sourceVerseKey ?? ''),
      wordFrom: Number(row.wordFrom ?? 1),
      wordTo: Number(row.wordTo ?? 1),
      surahsCount: Number(row.surahsCount ?? 1),
      ayahsCount: Number(row.ayahsCount ?? 1),
      occurrencesCount: Number(row.occurrencesCount ?? 1),
      labelAr: String(row.labelAr ?? ''),
      notes: String(row.notes ?? ''),
      status: String(row.status ?? 'published')
    };
  }
  if (resource === 'divisions') {
    return {
      divisionType: String(row.divisionType ?? 'juz'),
      divisionNumber: Number(row.divisionNumber ?? 1),
      surahRukuNumber: row.surahRukuNumber == null ? '' : String(row.surahRukuNumber),
      sajdahType: String(row.sajdahType ?? ''),
      versesCount: Number(row.versesCount ?? 1),
      firstVerseKey: String(row.firstVerseKey ?? ''),
      lastVerseKey: String(row.lastVerseKey ?? ''),
      notes: String(row.notes ?? '')
    };
  }
  return {
    themeText: String(row.themeText ?? ''),
    surahNumber: Number(row.surahNumber ?? 1),
    ayahFrom: Number(row.ayahFrom ?? 1),
    ayahTo: Number(row.ayahTo ?? 1),
    keywords: String(row.keywords ?? ''),
    notes: String(row.notes ?? ''),
    status: String(row.status ?? 'draft')
  };
}

function formToPayload(resource: KnowledgeResource, form: Record<string, unknown>): Record<string, unknown> {
  if (resource === 'topics') {
    const ayahs = String(form.ayahsText ?? '')
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      nameEn: String(form.nameEn ?? '').trim(),
      nameAr: String(form.nameAr ?? '').trim() || null,
      descriptionClean: String(form.descriptionClean ?? '').trim() || null,
      wikiLink: String(form.wikiLink ?? '').trim() || null,
      isThematic: Boolean(form.isThematic),
      isOntology: Boolean(form.isOntology),
      ayahs,
      status: String(form.status ?? 'published')
    };
  }
  if (resource === 'similar') {
    return {
      verseKey: String(form.verseKey ?? '').trim(),
      matchedAyahKey: String(form.matchedAyahKey ?? '').trim(),
      matchedWordsCount: Number(form.matchedWordsCount ?? 0),
      coverage: Number(form.coverage ?? 0),
      score: Number(form.score ?? 0),
      status: String(form.status ?? 'published')
    };
  }
  if (resource === 'mutashabihat') {
    return {
      phraseKey: String(form.phraseKey ?? '').trim(),
      sourceVerseKey: String(form.sourceVerseKey ?? '').trim(),
      wordFrom: Number(form.wordFrom ?? 1),
      wordTo: Number(form.wordTo ?? 1),
      surahsCount: Number(form.surahsCount ?? 1),
      ayahsCount: Number(form.ayahsCount ?? 1),
      occurrencesCount: Number(form.occurrencesCount ?? 1),
      labelAr: String(form.labelAr ?? '').trim() || null,
      notes: String(form.notes ?? '').trim() || null,
      status: String(form.status ?? 'published')
    };
  }
  if (resource === 'divisions') {
    const rukuRaw = String(form.surahRukuNumber ?? '').trim();
    const sajdahRaw = String(form.sajdahType ?? '').trim();
    return {
      divisionType: String(form.divisionType ?? 'juz'),
      divisionNumber: Number(form.divisionNumber ?? 1),
      surahRukuNumber: rukuRaw ? Number(rukuRaw) : null,
      sajdahType: sajdahRaw === 'optional' || sajdahRaw === 'required' ? sajdahRaw : null,
      versesCount: Number(form.versesCount ?? 0),
      firstVerseKey: String(form.firstVerseKey ?? '').trim(),
      lastVerseKey: String(form.lastVerseKey ?? '').trim(),
      notes: String(form.notes ?? '').trim() || null
    };
  }
  return {
    themeText: String(form.themeText ?? '').trim(),
    surahNumber: Number(form.surahNumber ?? 1),
    ayahFrom: Number(form.ayahFrom ?? 1),
    ayahTo: Number(form.ayahTo ?? 1),
    keywords: String(form.keywords ?? '').trim(),
    notes: String(form.notes ?? '').trim() || null,
    status: String(form.status ?? 'draft')
  };
}

function parseReaderLink(key: string): string | null {
  const m = key.trim().match(/^(\d{1,3}):(\d{1,3})$/);
  if (!m) return null;
  return `/quran?surah=${m[1]}&ayah=${m[2]}`;
}

export function KnowledgeRecordForm({
  locale,
  resource,
  mode,
  initialRecord
}: {
  locale: string;
  resource: KnowledgeResource;
  mode: 'create' | 'edit';
  initialRecord?: KnowledgeRecordData;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const labels = RESOURCE_LABELS[resource];
  const BackIcon = ar ? ArrowRight : ArrowLeft;
  const backHref = `/admin/datasets?tab=${resource}`;

  const [form, setForm] = useState<Record<string, unknown>>(() =>
    mode === 'edit' && initialRecord ? recordToForm(resource, initialRecord) : defaultFormFor(resource)
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  function setField(key: string, value: unknown) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const payload = formToPayload(resource, form);
      const url =
        mode === 'edit' && initialRecord
          ? `/api/admin/knowledge/${resource}/${encodeURIComponent(initialRecord.id)}`
          : `/api/admin/knowledge/${resource}`;
      const res = await fetch(url, {
        method: mode === 'edit' ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? (ar ? 'تعذر حفظ السجل.' : 'Could not save record.'));
        return;
      }
      if (mode === 'create' && data.id) {
        router.push(`/admin/datasets/${resource}/${encodeURIComponent(data.id)}`);
        router.refresh();
        return;
      }
      setSuccessMsg(ar ? 'تم حفظ التعديلات بنجاح.' : 'Changes saved successfully.');
      router.refresh();
    } catch {
      setErrorMsg(ar ? 'خطأ في الاتصال بالخادم.' : 'Network error while saving.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!initialRecord) return;
    setDeleting(true);
    setErrorMsg('');
    try {
      const res = await fetch(
        `/api/admin/knowledge/${resource}/${encodeURIComponent(initialRecord.id)}`,
        { method: 'DELETE' }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? (ar ? 'تعذر حذف السجل.' : 'Could not delete record.'));
        setDeleteOpen(false);
        return;
      }
      router.push(backHref);
      router.refresh();
    } catch {
      setErrorMsg(ar ? 'خطأ في الاتصال بالخادم.' : 'Network error while deleting.');
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  const readerLinks: Array<{ label: string; href: string }> = [];
  if (resource === 'similar') {
    const a = parseReaderLink(String(form.verseKey ?? ''));
    const b = parseReaderLink(String(form.matchedAyahKey ?? ''));
    if (a) readerLinks.push({ label: String(form.verseKey), href: a });
    if (b) readerLinks.push({ label: String(form.matchedAyahKey), href: b });
  } else if (resource === 'mutashabihat') {
    const a = parseReaderLink(String(form.sourceVerseKey ?? ''));
    if (a) readerLinks.push({ label: String(form.sourceVerseKey), href: a });
  } else if (resource === 'divisions') {
    const a = parseReaderLink(String(form.firstVerseKey ?? ''));
    const b = parseReaderLink(String(form.lastVerseKey ?? ''));
    if (a) readerLinks.push({ label: String(form.firstVerseKey), href: a });
    if (b) readerLinks.push({ label: String(form.lastVerseKey), href: b });
  } else if (resource === 'themes') {
    const s = Number(form.surahNumber ?? 0);
    const f = Number(form.ayahFrom ?? 0);
    if (s >= 1 && f >= 1) {
      readerLinks.push({ label: `${s}:${f}`, href: `/quran?surah=${s}&ayah=${f}` });
    }
  }

  return (
    <main dir={ar ? 'rtl' : 'ltr'} className="container-shell space-y-5 py-4 sm:space-y-6 sm:py-6 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" asChild className="-ms-2 gap-1.5 text-muted-foreground">
          <Link href={backHref}>
            <BackIcon className="size-4" />
            <span>{ar ? `العودة إلى ${labels.ar}` : `Back to ${labels.en}`}</span>
          </Link>
        </Button>
        {mode === 'edit' && initialRecord && (
          <span className="font-mono text-[11px] text-muted-foreground" dir="ltr">
            {initialRecord.id}
          </span>
        )}
      </div>

      <PageHeader
        eyebrow={ar ? `الإدارة · ${labels.ar}` : `Administration · ${labels.en}`}
        title={
          mode === 'create'
            ? ar
              ? `إضافة ${labels.singleAr} جديد`
              : `New ${labels.singleEn}`
            : ar
              ? `تعديل ${labels.singleAr}`
              : `Edit ${labels.singleEn}`
        }
        description={
          ar
            ? 'صفحة تحرير كاملة مرتبطة بواجهة التحقق والقاعدة الموحّدة. تُحفظ التغييرات فوراً دون المساس بطبقة المصدر الأصلية.'
            : 'Full-page editor backed by server validation and the unified knowledge store. Changes save without altering immutable source layers.'
        }
        actions={
          mode === 'edit' && initialRecord ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="size-4" />
              <span>{ar ? 'حذف السجل' : 'Delete'}</span>
            </Button>
          ) : null
        }
      />

      {errorMsg && <StatusAlert tone="error">{errorMsg}</StatusAlert>}
      {successMsg && <StatusAlert tone="success">{successMsg}</StatusAlert>}

      <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-5 lg:grid-cols-[1fr_300px] lg:items-start">
        <Card className="p-4 sm:p-6">
          <CardHeader className="p-0 pb-4">
            <CardTitle className="text-base">{ar ? 'بيانات السجل' : 'Record details'}</CardTitle>
            <CardDescription className="text-xs">
              {ar ? 'املأ الحقول المطلوبة ثم اضغط حفظ.' : 'Complete the required fields and save changes.'}
            </CardDescription>
          </CardHeader>
          <Separator className="mb-5" />
          <CardContent className="space-y-4 p-0">
            {resource === 'topics' && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <LabeledField htmlFor="nameEn" label={ar ? 'الاسم بالإنجليزية *' : 'English name *'}>
                    <Input
                      id="nameEn"
                      dir="ltr"
                      required
                      value={String(form.nameEn ?? '')}
                      onChange={(e) => setField('nameEn', e.target.value)}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="nameAr" label={ar ? 'الاسم بالعربية' : 'Arabic name'}>
                    <Input
                      id="nameAr"
                      dir="rtl"
                      value={String(form.nameAr ?? '')}
                      onChange={(e) => setField('nameAr', e.target.value)}
                    />
                  </LabeledField>
                </div>

                <LabeledField htmlFor="descriptionClean" label={ar ? 'الوصف' : 'Description'}>
                  <Textarea
                    id="descriptionClean"
                    rows={4}
                    value={String(form.descriptionClean ?? '')}
                    onChange={(e) => setField('descriptionClean', e.target.value)}
                  />
                </LabeledField>

                <LabeledField htmlFor="wikiLink" label={ar ? 'رابط مرجعي (Wikipedia / HTTPS)' : 'Reference URL (http/https)'}>
                  <Input
                    id="wikiLink"
                    dir="ltr"
                    type="url"
                    placeholder="https://"
                    value={String(form.wikiLink ?? '')}
                    onChange={(e) => setField('wikiLink', e.target.value)}
                  />
                </LabeledField>

                <LabeledField
                  htmlFor="ayahsText"
                  label={ar ? 'الآيات المرتبطة (مفصولة بفواصل مثل 2:255, 1:1-7)' : 'Linked verses (comma-separated, e.g. 2:255, 1:1-7)'}
                >
                  <Textarea
                    id="ayahsText"
                    dir="ltr"
                    rows={3}
                    className="font-mono text-xs"
                    value={String(form.ayahsText ?? '')}
                    onChange={(e) => setField('ayahsText', e.target.value)}
                  />
                </LabeledField>

                <div className="flex flex-wrap gap-6 pt-1">
                  <div className="flex items-center gap-2.5">
                    <Checkbox
                      id="isThematic"
                      checked={Boolean(form.isThematic)}
                      onCheckedChange={(c) => setField('isThematic', c === true)}
                    />
                    <Label htmlFor="isThematic" className="cursor-pointer text-sm font-normal">
                      {ar ? 'تصنيف موضوعي' : 'Thematic topic'}
                    </Label>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Checkbox
                      id="isOntology"
                      checked={Boolean(form.isOntology)}
                      onCheckedChange={(c) => setField('isOntology', c === true)}
                    />
                    <Label htmlFor="isOntology" className="cursor-pointer text-sm font-normal">
                      {ar ? 'تصنيف أنطولوجي' : 'Ontology concept'}
                    </Label>
                  </div>
                </div>
              </>
            )}

            {resource === 'similar' && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <LabeledField htmlFor="verseKey" label={ar ? 'مفتاح الآية المصدر (سورة:آية) *' : 'Source verse key (S:A) *'}>
                    <Input
                      id="verseKey"
                      dir="ltr"
                      required
                      placeholder="1:1"
                      className="font-mono tabular-nums"
                      value={String(form.verseKey ?? '')}
                      onChange={(e) => setField('verseKey', e.target.value)}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="matchedAyahKey" label={ar ? 'مفتاح الآية المطابقة (سورة:آية) *' : 'Matched verse key (S:A) *'}>
                    <Input
                      id="matchedAyahKey"
                      dir="ltr"
                      required
                      placeholder="27:30"
                      className="font-mono tabular-nums"
                      value={String(form.matchedAyahKey ?? '')}
                      onChange={(e) => setField('matchedAyahKey', e.target.value)}
                    />
                  </LabeledField>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <LabeledField htmlFor="matchedWordsCount" label={ar ? 'عدد الكلمات المطابقة' : 'Matched words'}>
                    <Input
                      id="matchedWordsCount"
                      type="number"
                      min={0}
                      max={500}
                      className="tabular-nums"
                      value={String(form.matchedWordsCount ?? 0)}
                      onChange={(e) => setField('matchedWordsCount', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="coverage" label={ar ? 'التغطية %' : 'Coverage %'}>
                    <Input
                      id="coverage"
                      type="number"
                      min={0}
                      max={100}
                      className="tabular-nums"
                      value={String(form.coverage ?? 0)}
                      onChange={(e) => setField('coverage', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="score" label={ar ? 'درجة التشابه %' : 'Score %'}>
                    <Input
                      id="score"
                      type="number"
                      min={0}
                      max={100}
                      className="tabular-nums"
                      value={String(form.score ?? 0)}
                      onChange={(e) => setField('score', Number(e.target.value))}
                    />
                  </LabeledField>
                </div>
              </>
            )}

            {resource === 'mutashabihat' && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <LabeledField htmlFor="phraseKey" label={ar ? 'مفتاح العبارة *' : 'Phrase key *'}>
                    <Input
                      id="phraseKey"
                      dir="ltr"
                      required
                      className="font-mono"
                      value={String(form.phraseKey ?? '')}
                      onChange={(e) => setField('phraseKey', e.target.value)}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="sourceVerseKey" label={ar ? 'مفتاح الآية المصدر (سورة:آية) *' : 'Source verse key (S:A) *'}>
                    <Input
                      id="sourceVerseKey"
                      dir="ltr"
                      required
                      placeholder="2:25"
                      className="font-mono tabular-nums"
                      value={String(form.sourceVerseKey ?? '')}
                      onChange={(e) => setField('sourceVerseKey', e.target.value)}
                    />
                  </LabeledField>
                </div>

                <LabeledField htmlFor="labelAr" label={ar ? 'التسمية العربية' : 'Arabic label'}>
                  <Input
                    id="labelAr"
                    dir="rtl"
                    value={String(form.labelAr ?? '')}
                    onChange={(e) => setField('labelAr', e.target.value)}
                  />
                </LabeledField>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <LabeledField htmlFor="wordFrom" label={ar ? 'من كلمة' : 'Word from'}>
                    <Input
                      id="wordFrom"
                      type="number"
                      min={1}
                      max={500}
                      className="tabular-nums"
                      value={String(form.wordFrom ?? 1)}
                      onChange={(e) => setField('wordFrom', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="wordTo" label={ar ? 'إلى كلمة' : 'Word to'}>
                    <Input
                      id="wordTo"
                      type="number"
                      min={1}
                      max={500}
                      className="tabular-nums"
                      value={String(form.wordTo ?? 1)}
                      onChange={(e) => setField('wordTo', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="surahsCount" label={ar ? 'السور' : 'Surahs'}>
                    <Input
                      id="surahsCount"
                      type="number"
                      min={1}
                      max={114}
                      className="tabular-nums"
                      value={String(form.surahsCount ?? 1)}
                      onChange={(e) => setField('surahsCount', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="ayahsCount" label={ar ? 'الآيات' : 'Ayahs'}>
                    <Input
                      id="ayahsCount"
                      type="number"
                      min={1}
                      max={6236}
                      className="tabular-nums"
                      value={String(form.ayahsCount ?? 1)}
                      onChange={(e) => setField('ayahsCount', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="occurrencesCount" label={ar ? 'التكرار' : 'Occurrences'}>
                    <Input
                      id="occurrencesCount"
                      type="number"
                      min={1}
                      max={10000}
                      className="tabular-nums"
                      value={String(form.occurrencesCount ?? 1)}
                      onChange={(e) => setField('occurrencesCount', Number(e.target.value))}
                    />
                  </LabeledField>
                </div>

                <LabeledField htmlFor="notes" label={ar ? 'ملاحظات علمية' : 'Notes'}>
                  <Textarea
                    id="notes"
                    rows={3}
                    value={String(form.notes ?? '')}
                    onChange={(e) => setField('notes', e.target.value)}
                  />
                </LabeledField>
              </>
            )}

            {resource === 'divisions' && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <LabeledField htmlFor="divisionType" label={ar ? 'نوع التقسيم *' : 'Division type *'}>
                    <Select
                      dir={ar ? 'rtl' : 'ltr'}
                      value={String(form.divisionType ?? 'juz')}
                      onValueChange={(v) => setField('divisionType', v)}
                    >
                      <SelectTrigger id="divisionType" className="h-10 w-full md:h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="juz">Juz ({ar ? 'جزء' : 'Juz'})</SelectItem>
                        <SelectItem value="hizb">Hizb ({ar ? 'حزب' : 'Hizb'})</SelectItem>
                        <SelectItem value="manzil">Manzil ({ar ? 'منزل' : 'Manzil'})</SelectItem>
                        <SelectItem value="rub">Rub ({ar ? 'ربع' : 'Rub'})</SelectItem>
                        <SelectItem value="ruku">Ruku ({ar ? 'ركوع' : 'Ruku'})</SelectItem>
                        <SelectItem value="sajda">Sajda ({ar ? 'سجدة' : 'Sajda'})</SelectItem>
                      </SelectContent>
                    </Select>
                  </LabeledField>
                  <LabeledField htmlFor="divisionNumber" label={ar ? 'الرقم *' : 'Number *'}>
                    <Input
                      id="divisionNumber"
                      type="number"
                      min={1}
                      max={1000}
                      required
                      className="tabular-nums"
                      value={String(form.divisionNumber ?? 1)}
                      onChange={(e) => setField('divisionNumber', Number(e.target.value))}
                    />
                  </LabeledField>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <LabeledField htmlFor="firstVerseKey" label={ar ? 'أول آية (سورة:آية) *' : 'First verse (S:A) *'}>
                    <Input
                      id="firstVerseKey"
                      dir="ltr"
                      required
                      className="font-mono tabular-nums"
                      value={String(form.firstVerseKey ?? '')}
                      onChange={(e) => setField('firstVerseKey', e.target.value)}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="lastVerseKey" label={ar ? 'آخر آية (سورة:آية) *' : 'Last verse (S:A) *'}>
                    <Input
                      id="lastVerseKey"
                      dir="ltr"
                      required
                      className="font-mono tabular-nums"
                      value={String(form.lastVerseKey ?? '')}
                      onChange={(e) => setField('lastVerseKey', e.target.value)}
                    />
                  </LabeledField>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <LabeledField htmlFor="versesCount" label={ar ? 'عدد الآيات' : 'Verses count'}>
                    <Input
                      id="versesCount"
                      type="number"
                      min={0}
                      max={6236}
                      className="tabular-nums"
                      value={String(form.versesCount ?? 1)}
                      onChange={(e) => setField('versesCount', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="surahRukuNumber" label={ar ? 'رقم الركوع بالسورة' : 'Surah ruku #'}>
                    <Input
                      id="surahRukuNumber"
                      type="number"
                      min={1}
                      max={1000}
                      className="tabular-nums"
                      value={String(form.surahRukuNumber ?? '')}
                      onChange={(e) => setField('surahRukuNumber', e.target.value)}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="sajdahType" label={ar ? 'نوع السجدة' : 'Sajdah type'}>
                    <Select
                      dir={ar ? 'rtl' : 'ltr'}
                      value={String(form.sajdahType ?? '') || 'none'}
                      onValueChange={(v) => setField('sajdahType', v === 'none' ? '' : v)}
                    >
                      <SelectTrigger id="sajdahType" className="h-10 w-full md:h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">{ar ? 'غير محدد' : 'None'}</SelectItem>
                        <SelectItem value="optional">{ar ? 'مستحبة' : 'Optional'}</SelectItem>
                        <SelectItem value="required">{ar ? 'واجبة' : 'Required'}</SelectItem>
                      </SelectContent>
                    </Select>
                  </LabeledField>
                </div>

                <LabeledField htmlFor="notes" label={ar ? 'ملاحظات' : 'Notes'}>
                  <Textarea
                    id="notes"
                    rows={3}
                    value={String(form.notes ?? '')}
                    onChange={(e) => setField('notes', e.target.value)}
                  />
                </LabeledField>
              </>
            )}

            {resource === 'themes' && (
              <>
                <LabeledField htmlFor="themeText" label={ar ? 'نص المحور التحريري *' : 'Editorial theme text *'}>
                  <Textarea
                    id="themeText"
                    rows={3}
                    required
                    value={String(form.themeText ?? '')}
                    onChange={(e) => setField('themeText', e.target.value)}
                  />
                </LabeledField>

                <div className="grid gap-4 sm:grid-cols-3">
                  <LabeledField htmlFor="surahNumber" label={ar ? 'رقم السورة (1-114) *' : 'Surah # (1-114) *'}>
                    <Input
                      id="surahNumber"
                      type="number"
                      min={1}
                      max={114}
                      required
                      className="tabular-nums"
                      value={String(form.surahNumber ?? 1)}
                      onChange={(e) => setField('surahNumber', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="ayahFrom" label={ar ? 'من آية *' : 'From ayah *'}>
                    <Input
                      id="ayahFrom"
                      type="number"
                      min={1}
                      max={286}
                      required
                      className="tabular-nums"
                      value={String(form.ayahFrom ?? 1)}
                      onChange={(e) => setField('ayahFrom', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField htmlFor="ayahTo" label={ar ? 'إلى آية *' : 'To ayah *'}>
                    <Input
                      id="ayahTo"
                      type="number"
                      min={1}
                      max={286}
                      required
                      className="tabular-nums"
                      value={String(form.ayahTo ?? 1)}
                      onChange={(e) => setField('ayahTo', Number(e.target.value))}
                    />
                  </LabeledField>
                </div>

                <LabeledField htmlFor="keywords" label={ar ? 'الكلمات المفتاحية' : 'Keywords'}>
                  <Input
                    id="keywords"
                    value={String(form.keywords ?? '')}
                    onChange={(e) => setField('keywords', e.target.value)}
                  />
                </LabeledField>

                <LabeledField htmlFor="notes" label={ar ? 'ملاحظات' : 'Notes'}>
                  <Textarea
                    id="notes"
                    rows={3}
                    value={String(form.notes ?? '')}
                    onChange={(e) => setField('notes', e.target.value)}
                  />
                </LabeledField>
              </>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4 lg:sticky lg:top-[68px]">
          {resource !== 'divisions' && (
            <Card className="p-4 sm:p-5">
              <CardHeader className="p-0 pb-3">
                <CardTitle className="text-sm">{ar ? 'حالة النشر' : 'Publishing status'}</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Select
                  dir={ar ? 'rtl' : 'ltr'}
                  value={String(form.status ?? 'published')}
                  onValueChange={(v) => setField('status', v)}
                >
                  <SelectTrigger className="h-10 w-full md:h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="published">{ar ? 'منشور' : 'Published'}</SelectItem>
                    <SelectItem value="draft">{ar ? 'مسودة' : 'Draft'}</SelectItem>
                    <SelectItem value="archived">{ar ? 'مؤرشف' : 'Archived'}</SelectItem>
                  </SelectContent>
                </Select>
              </CardContent>
            </Card>
          )}

          {mode === 'edit' && initialRecord && (
            <Card className="p-4 sm:p-5">
              <CardHeader className="p-0 pb-3">
                <CardTitle className="text-sm">{ar ? 'بيانات المصدر' : 'Provenance'}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 p-0 text-xs text-muted-foreground">
                <div className="flex items-center justify-between gap-2">
                  <span>{ar ? 'المصدر' : 'Source'}</span>
                  <span className="font-mono text-foreground" dir="ltr">
                    {String(initialRecord.sourceDatasetKey ?? 'midad.manual')}
                  </span>
                </div>
                {Boolean(initialRecord.updatedAt) && (
                  <div className="flex items-center justify-between gap-2">
                    <span>{ar ? 'آخر تحديث' : 'Updated'}</span>
                    <span className="font-mono tabular-nums text-foreground" dir="ltr">
                      {String(initialRecord.updatedAt).slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {readerLinks.length > 0 && (
            <Card className="p-4 sm:p-5">
              <CardHeader className="p-0 pb-3">
                <CardTitle className="text-sm">{ar ? 'روابط القارئ' : 'Quick reader links'}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2 p-0">
                {readerLinks.map((rl) => (
                  <Button key={`${rl.label}-${rl.href}`} variant="outline" size="sm" asChild className="h-9 gap-1.5 text-xs">
                    <Link href={rl.href}>
                      <BookOpenText className="size-3.5" />
                      <span dir="ltr">{rl.label}</span>
                      <ExternalLink className="size-3 opacity-60" />
                    </Link>
                  </Button>
                ))}
              </CardContent>
            </Card>
          )}

          <Card className="p-4 sm:p-5">
            <div className="flex flex-col gap-2">
              <Button type="submit" disabled={saving} className="h-10 w-full gap-1.5 md:h-9">
                {saving ? <Spinner className="size-4" /> : <Save className="size-4" />}
                <span>
                  {saving
                    ? ar
                      ? 'جارٍ الحفظ…'
                      : 'Saving…'
                    : mode === 'create'
                      ? ar
                        ? 'إنشاء السجل'
                        : 'Create record'
                      : ar
                        ? 'حفظ التغييرات'
                        : 'Save changes'}
                </span>
              </Button>
              <Button type="button" variant="outline" asChild className="h-10 w-full md:h-9">
                <Link href={backHref}>{ar ? 'إلغاء' : 'Cancel'}</Link>
              </Button>
            </div>
          </Card>
        </div>
      </form>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent dir={ar ? 'rtl' : 'ltr'}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ar ? 'تأكيد حذف السجل' : 'Confirm record deletion'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {ar
                ? 'سيتم حذف هذا السجل نهائياً من قاعدة المعرفة. لا يمكن التراجع عن هذا الإجراء.'
                : 'This record will be permanently deleted from the knowledge store. This action cannot be undone.'}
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
