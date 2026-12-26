'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Database,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import { Link } from '@/i18n/navigation';
import { EmptyState, LabeledField, PageHeader, StatusAlert } from '@/components/shared';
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
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

export type KnowledgeSummary = {
  datasets: number;
  importedDatasets: number;
  heldDatasets: number;
  topics: number;
  similarAyahs: number;
  mutashabihat: number;
  divisions: number;
  themes: number;
};

export type QulDatasetRow = {
  datasetKey: string;
  resourcePath: string;
  sourceUrl: string;
  licenseLabel: string;
  licenseUrl: string | null;
  licenseStatus: string;
  imported: boolean;
  recordCount: number;
  sourceSha256: string;
  importedAt: string | null;
};

type CrudResource = 'topics' | 'similar' | 'mutashabihat' | 'divisions' | 'themes';
type TabKey = 'datasets' | CrudResource;

type KnowledgeRow = Record<string, unknown> & { id: string };

const PAGE_SIZE = 25;

function safeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function defaultFormFor(resource: CrudResource): Record<string, unknown> {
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

function rowToForm(resource: CrudResource, row: KnowledgeRow): Record<string, unknown> {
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

function formToPayload(resource: CrudResource, form: Record<string, unknown>): Record<string, unknown> {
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
      versesCount: Number(form.versesCount ?? 1),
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

export function DatasetsCrudWorkbench({
  locale,
  initialSummary,
  initialDatasets
}: {
  locale: string;
  initialSummary: KnowledgeSummary;
  initialDatasets: QulDatasetRow[];
}) {
  const ar = locale === 'ar';
  const [summary, setSummary] = useState<KnowledgeSummary>(initialSummary);
  const [datasets, setDatasets] = useState<QulDatasetRow[]>(initialDatasets);
  const [tab, setTab] = useState<TabKey>('datasets');
  const [rows, setRows] = useState<KnowledgeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [divisionTypeFilter, setDivisionTypeFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<KnowledgeRow | null>(null);
  const [formState, setFormState] = useState<Record<string, unknown>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<KnowledgeRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(0);
      setQuery(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  async function refreshSummary() {
    try {
      const res = await fetch('/api/admin/knowledge/datasets', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { summary: KnowledgeSummary; datasets: QulDatasetRow[] };
      if (data.summary) setSummary(data.summary);
      if (data.datasets) setDatasets(data.datasets);
    } catch {
      // ignore transient summary refresh failures
    }
  }

  useEffect(() => {
    if (tab === 'datasets') return;
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(page * PAGE_SIZE)
        });
        if (query) params.set('q', query);
        if (tab === 'divisions') {
          if (divisionTypeFilter !== 'all') params.set('type', divisionTypeFilter);
        } else if (statusFilter !== 'all') {
          params.set('status', statusFilter);
        }
        const res = await fetch(`/api/admin/knowledge/${tab}?${params.toString()}`, {
          signal: controller.signal,
          cache: 'no-store'
        });
        const data = (await res.json()) as {
          total?: number;
          items?: KnowledgeRow[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error ?? 'Failed to load records');
        setRows(data.items ?? []);
        setTotal(Number(data.total ?? 0));
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : ar ? 'تعذر تحميل السجلات.' : 'Could not load records.');
      } finally {
        setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [tab, query, statusFilter, divisionTypeFilter, page, reloadNonce, ar]);

  function openCreate() {
    if (tab === 'datasets') return;
    setEditingRow(null);
    setFormState(defaultFormFor(tab));
    setFormError(null);
    setDialogOpen(true);
  }

  function openEdit(row: KnowledgeRow) {
    if (tab === 'datasets') return;
    setEditingRow(row);
    setFormState(rowToForm(tab, row));
    setFormError(null);
    setDialogOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (tab === 'datasets') return;
    setSaving(true);
    setFormError(null);
    try {
      const payload = formToPayload(tab, formState);
      const url = editingRow
        ? `/api/admin/knowledge/${tab}/${encodeURIComponent(editingRow.id)}`
        : `/api/admin/knowledge/${tab}`;
      const method = editingRow ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFormError(data.error ?? (ar ? 'تعذر حفظ التغييرات.' : 'Could not save changes.'));
        return;
      }
      toast.success(
        editingRow
          ? ar
            ? 'تم تحديث السجل بنجاح.'
            : 'Record updated.'
          : ar
            ? 'تم إنشاء السجل بنجاح.'
            : 'Record created.'
      );
      setDialogOpen(false);
      setReloadNonce((n) => n + 1);
      void refreshSummary();
    } catch {
      setFormError(ar ? 'خطأ في الاتصال بالخادم.' : 'Network error while saving.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || tab === 'datasets') return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/knowledge/${tab}/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE'
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? (ar ? 'تعذر حذف السجل.' : 'Could not delete record.'));
        return;
      }
      toast.success(ar ? 'تم حذف السجل.' : 'Record deleted.');
      setDeleteTarget(null);
      setReloadNonce((n) => n + 1);
      void refreshSummary();
    } catch {
      toast.error(ar ? 'خطأ في الاتصال بالخادم.' : 'Network error while deleting.');
    } finally {
      setDeleting(false);
    }
  }

  const tabs: { key: TabKey; label: string; count: number }[] = [
    { key: 'datasets', label: ar ? 'سجل الحزم' : 'Datasets Catalog', count: summary.datasets },
    { key: 'topics', label: ar ? 'الموضوعات' : 'Topics', count: summary.topics },
    { key: 'similar', label: ar ? 'الآيات المتشابهة' : 'Similar Ayahs', count: summary.similarAyahs },
    { key: 'mutashabihat', label: ar ? 'المتشابهات' : 'Mutashabihat', count: summary.mutashabihat },
    { key: 'divisions', label: ar ? 'التقسيمات' : 'Divisions', count: summary.divisions },
    { key: 'themes', label: ar ? 'المحاور التحريرية' : 'Editorial Themes', count: summary.themes }
  ];

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const PrevIcon = ar ? ArrowRight : ArrowLeft;
  const NextIcon = ar ? ArrowLeft : ArrowRight;

  const summaryItems: { label: string; value: number }[] = [
    { label: ar ? 'الحزم المفهرسة' : 'Datasets catalogued', value: summary.datasets },
    { label: ar ? 'معتمدة ومستوردة' : 'Approved imported', value: summary.importedDatasets },
    { label: ar ? 'مجمّدة بترخيص' : 'Held by license', value: summary.heldDatasets },
    { label: ar ? 'الموضوعات' : 'Topics', value: summary.topics },
    { label: ar ? 'الآيات المتشابهة' : 'Similar pairs', value: summary.similarAyahs },
    { label: ar ? 'المتشابهات' : 'Mutashabihat', value: summary.mutashabihat },
    { label: ar ? 'التقسيمات' : 'Divisions', value: summary.divisions },
    { label: ar ? 'المحاور التحريرية' : 'Editorial themes', value: summary.themes }
  ];

  function licenseStatusText(status: string): string {
    if (status === 'approved') return ar ? 'معتمد' : 'Approved';
    if (status === 'review_required') return ar ? 'يتطلب مراجعة' : 'Review required';
    if (status === 'permission_required') return ar ? 'يتطلب إذناً' : 'Permission required';
    return status;
  }

  function recordStatusText(status: unknown): string {
    const s = String(status ?? 'published');
    if (s === 'published') return ar ? 'منشور' : 'Published';
    if (s === 'draft') return ar ? 'مسودة' : 'Draft';
    if (s === 'archived') return ar ? 'مؤرشف' : 'Archived';
    return s;
  }

  function setField(key: string, value: unknown) {
    setFormState((prev) => ({ ...prev, [key]: value }));
  }

  const createLabelMap: Record<CrudResource, string> = {
    topics: ar ? 'إضافة موضوع' : 'New topic',
    similar: ar ? 'إضافة زوج آيات' : 'New similar pair',
    mutashabihat: ar ? 'إضافة عبارة متشابهة' : 'New phrase',
    divisions: ar ? 'إضافة تقسيم' : 'New division',
    themes: ar ? 'إضافة محور تحريري' : 'New editorial theme'
  };

  return (
    <main className="container-shell space-y-6 py-8">
      <PageHeader
        eyebrow={ar ? 'الإدارة · المعرفة القرآنية' : 'Administration · Knowledge'}
        icon={<Database className="size-3.5" />}
        title={ar ? 'حزم QUL وإدارة المعرفة' : 'QUL Datasets & Knowledge CRUD'}
        description={
          ar
            ? 'استعرض طبقة المصدر المحمية وحالة التراخيص، وأدر السجلات التحريرية القابلة للتعديل عبر جميع جداول المعرفة الخمسة دون المساس ببيانات المصدر.'
            : 'Audit the immutable QUL source catalog and license gates, and create, edit, or remove curated records across all five editable knowledge tables.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild className="h-9 whitespace-nowrap shrink-0">
              <Link href="/topics">{ar ? 'واجهة الموضوعات' : 'View Topics'}</Link>
            </Button>
            {tab !== 'datasets' && (
              <Button size="sm" onClick={openCreate} className="h-9 gap-1.5 whitespace-nowrap shrink-0">
                <Plus className="size-3.5" />
                <span>{createLabelMap[tab]}</span>
              </Button>
            )}
          </div>
        }
      />

      <Card className="grid grid-cols-2 gap-px overflow-hidden bg-border p-0 sm:grid-cols-4 lg:grid-cols-8">
        {summaryItems.map((item) => (
          <div key={item.label} className="bg-card px-3.5 py-3">
            <p className="truncate text-[11px] text-muted-foreground">{item.label}</p>
            <p className="mt-1 font-mono text-lg font-medium tabular-nums text-foreground">
              {formatNumber(item.value)}
            </p>
          </div>
        ))}
      </Card>

      <div
        dir={ar ? 'rtl' : 'ltr'}
        className="flex flex-wrap items-center gap-1 rounded-[var(--radius)] border border-border bg-muted/40 p-1"
        role="tablist"
        aria-label={ar ? 'أقسام إدارة البيانات' : 'Dataset management tabs'}
      >
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(t.key);
                setPage(0);
                setSearchInput('');
                setQuery('');
                setStatusFilter('all');
                setDivisionTypeFilter('all');
                setError(null);
              }}
              className={cn(
                'h-10 whitespace-nowrap shrink-0 rounded-[calc(var(--radius)-2px)] px-3 text-xs font-medium transition-colors sm:h-7 tabular-nums',
                active
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t.label} ({formatNumber(t.count)})
            </button>
          );
        })}
      </div>

      {tab === 'datasets' ? (
        <div className="space-y-4">
          <StatusAlert
            tone="info"
            title={ar ? 'بوابة التراخيص نشطة' : 'License gates enforced'}
          >
            {ar
              ? 'حزم morphology/* (review_required) و ayah-theme (permission_required) مفهرسة للتحقق بالبصمة الرقمية فقط وتبقى غير مستوردة (imported = false) حتى استيفاء المراجعة أو الإذن.'
              : 'The 6 morphology/* datasets (review_required) and ayah-theme (permission_required) are catalogued with SHA-256 verification and remain unimported until cleared.'}
          </StatusAlert>

          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="whitespace-nowrap">{ar ? 'مفتاح الحزمة' : 'Dataset key'}</TableHead>
                    <TableHead className="whitespace-nowrap">{ar ? 'حالة الترخيص' : 'License status'}</TableHead>
                    <TableHead className="whitespace-nowrap">{ar ? 'الترخيص' : 'License'}</TableHead>
                    <TableHead className="whitespace-nowrap">{ar ? 'الاستيراد' : 'Imported'}</TableHead>
                    <TableHead className="whitespace-nowrap text-end">{ar ? 'السجلات' : 'Records'}</TableHead>
                    <TableHead className="whitespace-nowrap">SHA-256</TableHead>
                    <TableHead className="whitespace-nowrap text-end">{ar ? 'المصدر' : 'Source'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {datasets.map((ds) => {
                    const src = safeUrl(ds.sourceUrl);
                    return (
                      <TableRow key={ds.datasetKey}>
                        <TableCell className="whitespace-nowrap font-mono text-xs text-foreground">
                          <div>{ds.datasetKey}</div>
                          <div className="text-[11px] text-muted-foreground">{ds.resourcePath}</div>
                        </TableCell>
                        <TableCell
                          className={cn(
                            'whitespace-nowrap text-xs font-medium',
                            ds.licenseStatus === 'approved'
                              ? 'text-foreground'
                              : 'text-muted-foreground'
                          )}
                        >
                          {licenseStatusText(ds.licenseStatus)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {ds.licenseLabel}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {ds.imported ? (ar ? 'نعم' : 'Yes') : ar ? 'لا (مجمّد)' : 'No (held)'}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-foreground">
                          {formatNumber(ds.recordCount)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                          {ds.sourceSha256.slice(0, 12)}…
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-end">
                          {src ? (
                            <a
                              href={src}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                            >
                              <span>{ar ? 'فتح' : 'Open'}</span>
                              <ExternalLink className="size-3" />
                            </a>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-md">
              <Search
                className={cn(
                  'pointer-events-none absolute top-1/2 size-4 -translate-y-1/2 text-muted-foreground',
                  ar ? 'right-3' : 'left-3'
                )}
              />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={ar ? 'بحث في السجلات...' : 'Search records...'}
                className={cn('h-11 sm:h-9', ar ? 'pr-9 pl-9' : 'pl-9 pr-9')}
                aria-label={ar ? 'بحث' : 'Search'}
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  className={cn(
                    'absolute top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground',
                    ar ? 'left-2' : 'right-2'
                  )}
                  aria-label={ar ? 'مسح البحث' : 'Clear search'}
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {tab === 'divisions' ? (
                <select
                  value={divisionTypeFilter}
                  onChange={(e) => {
                    setDivisionTypeFilter(e.target.value);
                    setPage(0);
                  }}
                  aria-label={ar ? 'تصفية نوع التقسيم' : 'Filter division type'}
                  className="h-11 rounded-[var(--radius)] border border-input bg-background px-3 text-xs text-foreground sm:h-9"
                >
                  <option value="all">{ar ? 'كل التقسيمات' : 'All types'}</option>
                  <option value="juz">Juz</option>
                  <option value="hizb">Hizb</option>
                  <option value="manzil">Manzil</option>
                  <option value="rub">Rub</option>
                  <option value="ruku">Ruku</option>
                  <option value="sajda">Sajda</option>
                </select>
              ) : (
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(0);
                  }}
                  aria-label={ar ? 'تصفية الحالة' : 'Filter status'}
                  className="h-11 rounded-[var(--radius)] border border-input bg-background px-3 text-xs text-foreground sm:h-9"
                >
                  <option value="all">{ar ? 'كل الحالات' : 'All statuses'}</option>
                  <option value="published">{ar ? 'منشور' : 'Published'}</option>
                  <option value="draft">{ar ? 'مسودة' : 'Draft'}</option>
                  <option value="archived">{ar ? 'مؤرشف' : 'Archived'}</option>
                </select>
              )}
            </div>
          </div>

          {error && <StatusAlert tone="error" title={error} />}

          <Card className="overflow-hidden p-0">
            <div className="flex items-center justify-between border-b border-border px-4 py-3 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {ar ? `${formatNumber(total)} سجل` : `${formatNumber(total)} records`}
              </span>
              {loading && (
                <span className="inline-flex items-center gap-1.5">
                  <Spinner className="size-3.5" />
                  <span>{ar ? 'جاري التحميل...' : 'Loading...'}</span>
                </span>
              )}
            </div>

            {rows.length === 0 ? (
              <EmptyState
                icon={<Database className="size-5" />}
                title={ar ? 'لا توجد سجلات' : 'No records found'}
                actions={
                  <Button size="sm" onClick={openCreate} className="gap-1.5">
                    <Plus className="size-3.5" />
                    <span>{createLabelMap[tab]}</span>
                  </Button>
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {tab === 'topics' && (
                        <>
                          <TableHead>{ar ? 'الموضوع' : 'Topic'}</TableHead>
                          <TableHead>{ar ? 'النوع' : 'Kind'}</TableHead>
                          <TableHead className="text-end">{ar ? 'الآيات' : 'Verses'}</TableHead>
                          <TableHead>{ar ? 'الحالة' : 'Status'}</TableHead>
                        </>
                      )}
                      {tab === 'similar' && (
                        <>
                          <TableHead>{ar ? 'الآية الأولى' : 'Source verse'}</TableHead>
                          <TableHead>{ar ? 'الآية المطابقة' : 'Matched verse'}</TableHead>
                          <TableHead className="text-end">{ar ? 'التغطية' : 'Coverage'}</TableHead>
                          <TableHead className="text-end">{ar ? 'الدرجة' : 'Score'}</TableHead>
                          <TableHead>{ar ? 'الحالة' : 'Status'}</TableHead>
                        </>
                      )}
                      {tab === 'mutashabihat' && (
                        <>
                          <TableHead>{ar ? 'المفتاح' : 'Phrase key'}</TableHead>
                          <TableHead>{ar ? 'المصدر' : 'Source'}</TableHead>
                          <TableHead className="text-end">{ar ? 'التكرار' : 'Occurrences'}</TableHead>
                          <TableHead>{ar ? 'الحالة' : 'Status'}</TableHead>
                        </>
                      )}
                      {tab === 'divisions' && (
                        <>
                          <TableHead>{ar ? 'النوع' : 'Type'}</TableHead>
                          <TableHead className="text-end">{ar ? 'الرقم' : 'Number'}</TableHead>
                          <TableHead>{ar ? 'النطاق' : 'Range'}</TableHead>
                          <TableHead className="text-end">{ar ? 'الآيات' : 'Verses'}</TableHead>
                        </>
                      )}
                      {tab === 'themes' && (
                        <>
                          <TableHead>{ar ? 'المحور' : 'Theme'}</TableHead>
                          <TableHead>{ar ? 'النطاق' : 'Range'}</TableHead>
                          <TableHead>{ar ? 'الكلمات المفتاحية' : 'Keywords'}</TableHead>
                          <TableHead>{ar ? 'الحالة' : 'Status'}</TableHead>
                        </>
                      )}
                      <TableHead className="whitespace-nowrap text-end">{ar ? 'إجراءات' : 'Actions'}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow key={row.id}>
                        {tab === 'topics' && (
                          <>
                            <TableCell className="max-w-sm">
                              <div className="truncate text-xs font-medium text-foreground">
                                {String(row.nameEn ?? '')}
                              </div>
                              {Boolean(row.nameAr) && (
                                <div className="font-arabic truncate text-xs text-muted-foreground" dir="rtl">
                                  {String(row.nameAr)}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                              {[
                                row.isThematic ? (ar ? 'موضوعي' : 'Thematic') : null,
                                row.isOntology ? (ar ? 'أنطولوجي' : 'Ontology') : null
                              ]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-foreground">
                              {formatNumber(Array.isArray(row.ayahs) ? row.ayahs.length : 0)}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                              {recordStatusText(row.status)}
                            </TableCell>
                          </>
                        )}
                        {tab === 'similar' && (
                          <>
                            <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-foreground">
                              {String(row.verseKey ?? '')}
                            </TableCell>
                            <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-foreground">
                              {String(row.matchedAyahKey ?? '')}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-muted-foreground">
                              {formatNumber(Number(row.coverage ?? 0))}%
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-foreground">
                              {formatNumber(Number(row.score ?? 0))}%
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                              {recordStatusText(row.status)}
                            </TableCell>
                          </>
                        )}
                        {tab === 'mutashabihat' && (
                          <>
                            <TableCell className="font-mono text-xs text-foreground">
                              <div>{String(row.phraseKey ?? '')}</div>
                              {Boolean(row.labelAr) && (
                                <div className="font-arabic text-xs text-muted-foreground" dir="rtl">
                                  {String(row.labelAr)}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                              {String(row.sourceVerseKey ?? '')} ({String(row.wordFrom ?? 1)}–{String(row.wordTo ?? 1)})
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-foreground">
                              {formatNumber(Number(row.occurrencesCount ?? 0))}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                              {recordStatusText(row.status)}
                            </TableCell>
                          </>
                        )}
                        {tab === 'divisions' && (
                          <>
                            <TableCell className="whitespace-nowrap text-xs font-medium text-foreground">
                              {String(row.divisionType ?? '')}
                              {row.sajdahType ? ` · ${String(row.sajdahType)}` : ''}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-foreground">
                              {formatNumber(Number(row.divisionNumber ?? 0))}
                            </TableCell>
                            <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                              {String(row.firstVerseKey ?? '')} – {String(row.lastVerseKey ?? '')}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-foreground">
                              {formatNumber(Number(row.versesCount ?? 0))}
                            </TableCell>
                          </>
                        )}
                        {tab === 'themes' && (
                          <>
                            <TableCell className="max-w-md truncate text-xs font-medium text-foreground">
                              {String(row.themeText ?? '')}
                            </TableCell>
                            <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                              {String(row.surahNumber ?? 1)}:{String(row.ayahFrom ?? 1)}–{String(row.ayahTo ?? 1)}
                            </TableCell>
                            <TableCell className="max-w-xs truncate text-xs text-muted-foreground">
                              {String(row.keywords ?? '') || '—'}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                              {recordStatusText(row.status)}
                            </TableCell>
                          </>
                        )}
                        <TableCell className="whitespace-nowrap text-end">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openEdit(row)}
                              className="size-8"
                              aria-label={ar ? 'تعديل' : 'Edit'}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setDeleteTarget(row)}
                              className="size-8 text-destructive hover:text-destructive"
                              aria-label={ar ? 'حذف' : 'Delete'}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {total > PAGE_SIZE && (
              <div className="flex items-center justify-between border-t border-border px-4 py-3">
                <span className="text-xs text-muted-foreground tabular-nums">
                  {ar
                    ? `صفحة ${formatNumber(page + 1)} من ${formatNumber(totalPages)}`
                    : `Page ${formatNumber(page + 1)} of ${formatNumber(totalPages)}`}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page === 0 || loading}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="h-9 gap-1.5 whitespace-nowrap shrink-0 sm:h-8"
                  >
                    <PrevIcon className="size-3.5" />
                    <span>{ar ? 'السابق' : 'Previous'}</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page + 1 >= totalPages || loading}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    className="h-9 gap-1.5 whitespace-nowrap shrink-0 sm:h-8"
                  >
                    <span>{ar ? 'التالي' : 'Next'}</span>
                    <NextIcon className="size-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => !saving && setDialogOpen(open)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingRow
                ? ar
                  ? 'تعديل السجل'
                  : 'Edit record'
                : tab !== 'datasets'
                  ? createLabelMap[tab]
                  : ''}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? 'التعديلات تُحفظ في جداول المعرفة القابلة للتحرير دون تعديل بيانات المصدر المرجعية.'
                : 'Changes apply to curated knowledge tables only; immutable QUL source records remain untouched.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            {formError && <StatusAlert tone="error" title={formError} />}

            {tab === 'topics' && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <LabeledField label={ar ? 'الاسم بالإنجليزية' : 'Name (English)'}>
                    <Input
                      required
                      value={String(formState.nameEn ?? '')}
                      onChange={(e) => setField('nameEn', e.target.value)}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'الاسم بالعربية' : 'Name (Arabic)'}>
                    <Input
                      dir="rtl"
                      value={String(formState.nameAr ?? '')}
                      onChange={(e) => setField('nameAr', e.target.value)}
                    />
                  </LabeledField>
                </div>
                <LabeledField label={ar ? 'الوصف النصي (بدون HTML)' : 'Plain-text description'}>
                  <Textarea
                    rows={3}
                    value={String(formState.descriptionClean ?? '')}
                    onChange={(e) => setField('descriptionClean', e.target.value)}
                  />
                </LabeledField>
                <LabeledField label={ar ? 'رابط مرجعي (http/https)' : 'Reference URL (http/https)'}>
                  <Input
                    dir="ltr"
                    value={String(formState.wikiLink ?? '')}
                    onChange={(e) => setField('wikiLink', e.target.value)}
                  />
                </LabeledField>
                <LabeledField label={ar ? 'الآيات المرتبطة (مفصولة بفاصلة)' : 'Linked verses (comma-separated)'}>
                  <Input
                    dir="ltr"
                    placeholder="1:1, 2:255"
                    value={String(formState.ayahsText ?? '')}
                    onChange={(e) => setField('ayahsText', e.target.value)}
                  />
                </LabeledField>
                <div className="flex flex-wrap items-center gap-6">
                  <label className="flex items-center gap-2 text-xs">
                    <Checkbox
                      checked={Boolean(formState.isThematic)}
                      onCheckedChange={(v) => setField('isThematic', v === true)}
                    />
                    <span>{ar ? 'موضوعي' : 'Thematic'}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <Checkbox
                      checked={Boolean(formState.isOntology)}
                      onCheckedChange={(v) => setField('isOntology', v === true)}
                    />
                    <span>{ar ? 'أنطولوجي' : 'Ontology'}</span>
                  </label>
                </div>
                <LabeledField label={ar ? 'الحالة' : 'Status'}>
                  <select
                    value={String(formState.status ?? 'published')}
                    onChange={(e) => setField('status', e.target.value)}
                    className="h-9 w-full rounded-[var(--radius)] border border-input bg-background px-3 text-sm"
                  >
                    <option value="published">{ar ? 'منشور' : 'Published'}</option>
                    <option value="draft">{ar ? 'مسودة' : 'Draft'}</option>
                    <option value="archived">{ar ? 'مؤرشف' : 'Archived'}</option>
                  </select>
                </LabeledField>
              </>
            )}

            {tab === 'similar' && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <LabeledField label={ar ? 'الآية الأولى (S:A)' : 'Source verse (S:A)'}>
                    <Input
                      required
                      dir="ltr"
                      value={String(formState.verseKey ?? '')}
                      onChange={(e) => setField('verseKey', e.target.value)}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'الآية المطابقة (S:A)' : 'Matched verse (S:A)'}>
                    <Input
                      required
                      dir="ltr"
                      value={String(formState.matchedAyahKey ?? '')}
                      onChange={(e) => setField('matchedAyahKey', e.target.value)}
                    />
                  </LabeledField>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <LabeledField label={ar ? 'الكلمات المشتركة' : 'Shared words'}>
                    <Input
                      type="number"
                      min={0}
                      max={500}
                      value={String(formState.matchedWordsCount ?? 1)}
                      onChange={(e) => setField('matchedWordsCount', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'التغطية %' : 'Coverage %'}>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={String(formState.coverage ?? 50)}
                      onChange={(e) => setField('coverage', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'الدرجة %' : 'Score %'}>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={String(formState.score ?? 50)}
                      onChange={(e) => setField('score', Number(e.target.value))}
                    />
                  </LabeledField>
                </div>
                <LabeledField label={ar ? 'الحالة' : 'Status'}>
                  <select
                    value={String(formState.status ?? 'published')}
                    onChange={(e) => setField('status', e.target.value)}
                    className="h-9 w-full rounded-[var(--radius)] border border-input bg-background px-3 text-sm"
                  >
                    <option value="published">{ar ? 'منشور' : 'Published'}</option>
                    <option value="draft">{ar ? 'مسودة' : 'Draft'}</option>
                    <option value="archived">{ar ? 'مؤرشف' : 'Archived'}</option>
                  </select>
                </LabeledField>
              </>
            )}

            {tab === 'mutashabihat' && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <LabeledField label={ar ? 'مفتاح العبارة' : 'Phrase key'}>
                    <Input
                      required
                      dir="ltr"
                      value={String(formState.phraseKey ?? '')}
                      onChange={(e) => setField('phraseKey', e.target.value)}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'آية المصدر (S:A)' : 'Source verse (S:A)'}>
                    <Input
                      required
                      dir="ltr"
                      value={String(formState.sourceVerseKey ?? '')}
                      onChange={(e) => setField('sourceVerseKey', e.target.value)}
                    />
                  </LabeledField>
                </div>
                <LabeledField label={ar ? 'عنوان عربي للعبارة' : 'Arabic label'}>
                  <Input
                    dir="rtl"
                    value={String(formState.labelAr ?? '')}
                    onChange={(e) => setField('labelAr', e.target.value)}
                  />
                </LabeledField>
                <div className="grid gap-3 sm:grid-cols-3">
                  <LabeledField label={ar ? 'من كلمة' : 'Word from'}>
                    <Input
                      type="number"
                      min={1}
                      value={String(formState.wordFrom ?? 1)}
                      onChange={(e) => setField('wordFrom', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'إلى كلمة' : 'Word to'}>
                    <Input
                      type="number"
                      min={1}
                      value={String(formState.wordTo ?? 1)}
                      onChange={(e) => setField('wordTo', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'التكرارات' : 'Occurrences'}>
                    <Input
                      type="number"
                      min={1}
                      value={String(formState.occurrencesCount ?? 1)}
                      onChange={(e) => setField('occurrencesCount', Number(e.target.value))}
                    />
                  </LabeledField>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <LabeledField label={ar ? 'عدد السور' : 'Surahs count'}>
                    <Input
                      type="number"
                      min={1}
                      max={114}
                      value={String(formState.surahsCount ?? 1)}
                      onChange={(e) => setField('surahsCount', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'عدد الآيات' : 'Ayahs count'}>
                    <Input
                      type="number"
                      min={1}
                      max={6236}
                      value={String(formState.ayahsCount ?? 1)}
                      onChange={(e) => setField('ayahsCount', Number(e.target.value))}
                    />
                  </LabeledField>
                </div>
                <LabeledField label={ar ? 'ملاحظات' : 'Notes'}>
                  <Textarea
                    rows={2}
                    value={String(formState.notes ?? '')}
                    onChange={(e) => setField('notes', e.target.value)}
                  />
                </LabeledField>
                <LabeledField label={ar ? 'الحالة' : 'Status'}>
                  <select
                    value={String(formState.status ?? 'published')}
                    onChange={(e) => setField('status', e.target.value)}
                    className="h-9 w-full rounded-[var(--radius)] border border-input bg-background px-3 text-sm"
                  >
                    <option value="published">{ar ? 'منشور' : 'Published'}</option>
                    <option value="draft">{ar ? 'مسودة' : 'Draft'}</option>
                    <option value="archived">{ar ? 'مؤرشف' : 'Archived'}</option>
                  </select>
                </LabeledField>
              </>
            )}

            {tab === 'divisions' && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <LabeledField label={ar ? 'نوع التقسيم' : 'Division type'}>
                    <select
                      value={String(formState.divisionType ?? 'juz')}
                      onChange={(e) => setField('divisionType', e.target.value)}
                      className="h-9 w-full rounded-[var(--radius)] border border-input bg-background px-3 text-sm"
                    >
                      <option value="juz">juz</option>
                      <option value="hizb">hizb</option>
                      <option value="manzil">manzil</option>
                      <option value="rub">rub</option>
                      <option value="ruku">ruku</option>
                      <option value="sajda">sajda</option>
                    </select>
                  </LabeledField>
                  <LabeledField label={ar ? 'الرقم' : 'Number'}>
                    <Input
                      type="number"
                      min={1}
                      max={1000}
                      value={String(formState.divisionNumber ?? 1)}
                      onChange={(e) => setField('divisionNumber', Number(e.target.value))}
                    />
                  </LabeledField>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <LabeledField label={ar ? 'أول آية (S:A)' : 'First verse (S:A)'}>
                    <Input
                      required
                      dir="ltr"
                      value={String(formState.firstVerseKey ?? '')}
                      onChange={(e) => setField('firstVerseKey', e.target.value)}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'آخر آية (S:A)' : 'Last verse (S:A)'}>
                    <Input
                      required
                      dir="ltr"
                      value={String(formState.lastVerseKey ?? '')}
                      onChange={(e) => setField('lastVerseKey', e.target.value)}
                    />
                  </LabeledField>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <LabeledField label={ar ? 'عدد الآيات' : 'Verses count'}>
                    <Input
                      type="number"
                      min={0}
                      max={6236}
                      value={String(formState.versesCount ?? 1)}
                      onChange={(e) => setField('versesCount', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'ركوع السورة' : 'Surah ruku'}>
                    <Input
                      type="number"
                      min={1}
                      value={String(formState.surahRukuNumber ?? '')}
                      onChange={(e) => setField('surahRukuNumber', e.target.value)}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'حكم السجدة' : 'Sajda ruling'}>
                    <select
                      value={String(formState.sajdahType ?? '')}
                      onChange={(e) => setField('sajdahType', e.target.value)}
                      className="h-9 w-full rounded-[var(--radius)] border border-input bg-background px-3 text-sm"
                    >
                      <option value="">—</option>
                      <option value="optional">{ar ? 'مستحبة' : 'optional'}</option>
                      <option value="required">{ar ? 'واجبة' : 'required'}</option>
                    </select>
                  </LabeledField>
                </div>
                <LabeledField label={ar ? 'ملاحظات' : 'Notes'}>
                  <Textarea
                    rows={2}
                    value={String(formState.notes ?? '')}
                    onChange={(e) => setField('notes', e.target.value)}
                  />
                </LabeledField>
              </>
            )}

            {tab === 'themes' && (
              <>
                <LabeledField label={ar ? 'عنوان المحور التحريري' : 'Editorial theme text'}>
                  <Input
                    required
                    value={String(formState.themeText ?? '')}
                    onChange={(e) => setField('themeText', e.target.value)}
                  />
                </LabeledField>
                <div className="grid gap-3 sm:grid-cols-3">
                  <LabeledField label={ar ? 'السورة' : 'Surah'}>
                    <Input
                      type="number"
                      min={1}
                      max={114}
                      value={String(formState.surahNumber ?? 1)}
                      onChange={(e) => setField('surahNumber', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'من آية' : 'Ayah from'}>
                    <Input
                      type="number"
                      min={1}
                      max={286}
                      value={String(formState.ayahFrom ?? 1)}
                      onChange={(e) => setField('ayahFrom', Number(e.target.value))}
                    />
                  </LabeledField>
                  <LabeledField label={ar ? 'إلى آية' : 'Ayah to'}>
                    <Input
                      type="number"
                      min={1}
                      max={286}
                      value={String(formState.ayahTo ?? 1)}
                      onChange={(e) => setField('ayahTo', Number(e.target.value))}
                    />
                  </LabeledField>
                </div>
                <LabeledField label={ar ? 'كلمات مفتاحية' : 'Keywords'}>
                  <Input
                    value={String(formState.keywords ?? '')}
                    onChange={(e) => setField('keywords', e.target.value)}
                  />
                </LabeledField>
                <LabeledField label={ar ? 'ملاحظات' : 'Notes'}>
                  <Textarea
                    rows={2}
                    value={String(formState.notes ?? '')}
                    onChange={(e) => setField('notes', e.target.value)}
                  />
                </LabeledField>
                <LabeledField label={ar ? 'الحالة' : 'Status'}>
                  <select
                    value={String(formState.status ?? 'draft')}
                    onChange={(e) => setField('status', e.target.value)}
                    className="h-9 w-full rounded-[var(--radius)] border border-input bg-background px-3 text-sm"
                  >
                    <option value="published">{ar ? 'منشور' : 'Published'}</option>
                    <option value="draft">{ar ? 'مسودة' : 'Draft'}</option>
                    <option value="archived">{ar ? 'مؤرشف' : 'Archived'}</option>
                  </select>
                </LabeledField>
              </>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => setDialogOpen(false)}
              >
                {ar ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Spinner className="me-1.5 size-3.5" />}
                <span>{editingRow ? (ar ? 'حفظ التعديلات' : 'Save changes') : ar ? 'إنشاء' : 'Create'}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && !deleting && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ar ? 'تأكيد حذف السجل' : 'Confirm record deletion'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {ar
                ? 'سيتم حذف هذا السجل نهائياً من جدول المعرفة القابل للتحرير. لن تتأثر سجلات المصدر المرجعية المحمية.'
                : 'This record will be permanently removed from the curated knowledge table. Immutable source records are unaffected.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{ar ? 'إلغاء' : 'Cancel'}</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting && <Spinner className="me-1.5 size-3.5" />}
              <span>{ar ? 'حذف' : 'Delete'}</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
