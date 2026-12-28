'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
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
import { Link } from '@/i18n/navigation';
import { EmptyState, PageHeader, StatusAlert } from '@/components/shared';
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
const VALID_TABS: readonly TabKey[] = ['datasets', 'topics', 'similar', 'mutashabihat', 'divisions', 'themes'];

function safeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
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
  const searchParams = useSearchParams();
  const initialTabParam = searchParams.get('tab') as TabKey | null;
  const resolvedInitialTab: TabKey =
    initialTabParam && VALID_TABS.includes(initialTabParam) ? initialTabParam : 'datasets';

  const [summary, setSummary] = useState<KnowledgeSummary>(initialSummary);
  const [datasets, setDatasets] = useState<QulDatasetRow[]>(initialDatasets);
  const [tab, setTab] = useState<TabKey>(resolvedInitialTab);
  const [rows, setRows] = useState<KnowledgeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [divisionTypeFilter, setDivisionTypeFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [deleteTarget, setDeleteTarget] = useState<KnowledgeRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const nextTab = searchParams.get('tab') as TabKey | null;
    if (nextTab && VALID_TABS.includes(nextTab) && nextTab !== tab) {
      setTab(nextTab);
      setPage(0);
    }
  }, [searchParams, tab]);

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

  function selectTab(next: TabKey) {
    setTab(next);
    setPage(0);
    setSearchInput('');
    setQuery('');
    setStatusFilter('all');
    setDivisionTypeFilter('all');
    setError(null);
    setNotice(null);
    window.history.replaceState(null, '', `/${locale}/admin/datasets?tab=${next}`);
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || tab === 'datasets') return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/knowledge/${tab}/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE'
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? (ar ? 'تعذر حذف السجل.' : 'Could not delete record.'));
        setDeleteTarget(null);
        return;
      }
      setNotice(ar ? 'تم حذف السجل بنجاح.' : 'Record deleted successfully.');
      setDeleteTarget(null);
      setReloadNonce((n) => n + 1);
      void refreshSummary();
    } catch {
      setError(ar ? 'خطأ في الاتصال بالخادم.' : 'Network error while deleting.');
      setDeleteTarget(null);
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

  function rowPrimaryTitle(resource: CrudResource, row: KnowledgeRow): string {
    if (resource === 'topics') return String(ar ? row.nameAr || row.nameEn || '' : row.nameEn || row.nameAr || '');
    if (resource === 'similar') return `${String(row.verseKey ?? '')} ↔ ${String(row.matchedAyahKey ?? '')}`;
    if (resource === 'mutashabihat') return String(row.labelAr || row.phraseKey || '');
    if (resource === 'divisions') return `${String(row.divisionType ?? '')} #${String(row.divisionNumber ?? '')}`;
    return String(row.themeText ?? '');
  }

  function rowSecondaryMeta(resource: CrudResource, row: KnowledgeRow): string {
    if (resource === 'topics') {
      const count = Array.isArray(row.ayahs) ? row.ayahs.length : 0;
      const kinds = [
        row.isThematic ? (ar ? 'موضوعي' : 'Thematic') : null,
        row.isOntology ? (ar ? 'أنطولوجي' : 'Ontology') : null
      ].filter(Boolean);
      return [...kinds, ar ? `${formatNumber(count)} آية` : `${formatNumber(count)} verses`, recordStatusText(row.status)].join(' · ');
    }
    if (resource === 'similar') {
      return `${ar ? 'تغطية' : 'Coverage'} ${formatNumber(Number(row.coverage ?? 0))}% · ${ar ? 'درجة' : 'Score'} ${formatNumber(Number(row.score ?? 0))}% · ${recordStatusText(row.status)}`;
    }
    if (resource === 'mutashabihat') {
      return `${String(row.sourceVerseKey ?? '')} · ${ar ? `${formatNumber(Number(row.occurrencesCount ?? 0))} تكرار` : `${formatNumber(Number(row.occurrencesCount ?? 0))} occ.`} · ${recordStatusText(row.status)}`;
    }
    if (resource === 'divisions') {
      return `${String(row.firstVerseKey ?? '')} – ${String(row.lastVerseKey ?? '')} · ${ar ? `${formatNumber(Number(row.versesCount ?? 0))} آية` : `${formatNumber(Number(row.versesCount ?? 0))} verses`}`;
    }
    return `${String(row.surahNumber ?? 1)}:${String(row.ayahFrom ?? 1)}–${String(row.ayahTo ?? 1)} · ${recordStatusText(row.status)}`;
  }

  const createLabelMap: Record<CrudResource, string> = {
    topics: ar ? 'إضافة موضوع' : 'New topic',
    similar: ar ? 'إضافة زوج آيات' : 'New similar pair',
    mutashabihat: ar ? 'إضافة عبارة متشابهة' : 'New phrase',
    divisions: ar ? 'إضافة تقسيم' : 'New division',
    themes: ar ? 'إضافة محور تحريري' : 'New editorial theme'
  };

  return (
    <main className="container-shell space-y-5 py-4 sm:space-y-6 sm:py-6 md:py-8">
      <PageHeader
        eyebrow={ar ? 'الإدارة · المعرفة القرآنية' : 'Administration · Knowledge'}
        icon={<Database className="size-3.5" />}
        title={ar ? 'حزم QUL وإدارة المعرفة' : 'QUL Datasets & Knowledge CRUD'}
        description={
          ar
            ? 'استعرض طبقة المصدر المحمية وحالة التراخيص، وأدر السجلات التحريرية عبر صفحات إنشاء وتعديل كاملة لجميع جداول المعرفة الخمسة.'
            : 'Audit the immutable QUL source catalog and license gates, and manage records with dedicated full-page create and edit flows across all five knowledge tables.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild className="h-9 whitespace-nowrap shrink-0">
              <Link href="/topics">{ar ? 'واجهة الموضوعات' : 'View Topics'}</Link>
            </Button>
            {tab !== 'datasets' && (
              <Button size="sm" asChild className="h-9 gap-1.5 whitespace-nowrap shrink-0">
                <Link href={`/admin/datasets/${tab}/new`}>
                  <Plus className="size-3.5" />
                  <span>{createLabelMap[tab]}</span>
                </Link>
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

      {/* Fluent 2 Pivot Underline Tab Bar */}
      <div
        dir={ar ? 'rtl' : 'ltr'}
        className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-border"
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
              onClick={() => selectTab(t.key)}
              className={cn(
                'relative h-10 shrink-0 whitespace-nowrap px-3 text-sm font-medium transition-colors duration-150 tabular-nums',
                active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <span>
                {t.label}{' '}
                <span className="font-mono text-xs opacity-75">({formatNumber(t.count)})</span>
              </span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 bottom-0 h-[2.5px] rounded-full bg-primary"
                />
              )}
            </button>
          );
        })}
      </div>

      {notice && <StatusAlert tone="success">{notice}</StatusAlert>}
      {error && <StatusAlert tone="error">{error}</StatusAlert>}

      {tab === 'datasets' ? (
        <div className="space-y-4">
          <StatusAlert
            tone="info"
            title={ar ? 'بوابة التراخيص نشطة' : 'License gates enforced'}
          >
            {ar
              ? 'حزم morphology/* (review_required) و ayah-theme (permission_required) مفهرسة للتحقق بالبصمة الرقمية فقط وتبقى غير مستوردة حتى استيفاء المراجعة أو الإذن.'
              : 'The morphology/* datasets (review_required) and ayah-theme (permission_required) are catalogued with SHA-256 verification and remain unimported until cleared.'}
          </StatusAlert>

          <Card className="gap-0 overflow-hidden p-0">
            {/* Mobile card list */}
            <div className="divide-y divide-border md:hidden">
              {datasets.map((ds) => {
                const src = safeUrl(ds.sourceUrl);
                return (
                  <div key={ds.datasetKey} className="space-y-1.5 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs font-medium text-foreground" dir="ltr">
                          {ds.datasetKey}
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground" dir="ltr">
                          {ds.resourcePath}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-xs tabular-nums text-foreground">
                        {formatNumber(ds.recordCount)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>
                        {licenseStatusText(ds.licenseStatus)} · {ds.imported ? (ar ? 'مستورد' : 'Imported') : ar ? 'مجمّد' : 'Held'}
                      </span>
                      {src && (
                        <a
                          href={src}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <span>{ar ? 'المصدر' : 'Source'}</span>
                          <ExternalLink className="size-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop data table */}
            <div className="hidden overflow-x-auto md:block">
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
                            ds.licenseStatus === 'approved' ? 'text-foreground' : 'text-muted-foreground'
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
                className={cn('h-10 sm:h-9', ar ? 'pr-9 pl-9' : 'pl-9 pr-9')}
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
                  className="h-10 rounded-[var(--radius)] border border-input bg-card px-3 text-xs text-foreground sm:h-9"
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
                  className="h-10 rounded-[var(--radius)] border border-input bg-card px-3 text-xs text-foreground sm:h-9"
                >
                  <option value="all">{ar ? 'كل الحالات' : 'All statuses'}</option>
                  <option value="published">{ar ? 'منشور' : 'Published'}</option>
                  <option value="draft">{ar ? 'مسودة' : 'Draft'}</option>
                  <option value="archived">{ar ? 'مؤرشف' : 'Archived'}</option>
                </select>
              )}
            </div>
          </div>

          <Card className="gap-0 overflow-hidden p-0">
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
                  <Button size="sm" asChild className="gap-1.5">
                    <Link href={`/admin/datasets/${tab}/new`}>
                      <Plus className="size-3.5" />
                      <span>{createLabelMap[tab]}</span>
                    </Link>
                  </Button>
                }
              />
            ) : (
              <>
                {/* Mobile full-width tap cards */}
                <div className="divide-y divide-border md:hidden">
                  {rows.map((row) => (
                    <div key={row.id} className="space-y-2 p-4">
                      <Link
                        href={`/admin/datasets/${tab}/${encodeURIComponent(row.id)}`}
                        className="block space-y-1"
                      >
                        <p className="line-clamp-2 text-sm font-medium text-foreground">
                          {rowPrimaryTitle(tab, row)}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {rowSecondaryMeta(tab, row)}
                        </p>
                      </Link>
                      <div className="flex items-center gap-2 pt-1">
                        <Button variant="outline" size="sm" asChild className="h-9 flex-1 gap-1.5 text-xs">
                          <Link href={`/admin/datasets/${tab}/${encodeURIComponent(row.id)}`}>
                            <Pencil className="size-3.5" />
                            <span>{ar ? 'تعديل' : 'Edit'}</span>
                          </Link>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDeleteTarget(row)}
                          className="h-9 gap-1.5 px-3 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                          aria-label={ar ? 'حذف' : 'Delete'}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop data table */}
                <div className="hidden overflow-x-auto md:block">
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
                                <Link
                                  href={`/admin/datasets/topics/${encodeURIComponent(row.id)}`}
                                  className="block hover:text-primary"
                                >
                                  <div className="truncate text-xs font-medium text-foreground hover:text-primary">
                                    {String(row.nameEn ?? '')}
                                  </div>
                                  {Boolean(row.nameAr) && (
                                    <div className="truncate text-xs text-muted-foreground" dir="rtl">
                                      {String(row.nameAr)}
                                    </div>
                                  )}
                                </Link>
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
                                <Link href={`/admin/datasets/similar/${encodeURIComponent(row.id)}`} className="hover:text-primary hover:underline">
                                  {String(row.verseKey ?? '')}
                                </Link>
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
                                <Link href={`/admin/datasets/mutashabihat/${encodeURIComponent(row.id)}`} className="block hover:text-primary">
                                  <div>{String(row.phraseKey ?? '')}</div>
                                  {Boolean(row.labelAr) && (
                                    <div className="font-sans text-xs text-muted-foreground" dir="rtl">
                                      {String(row.labelAr)}
                                    </div>
                                  )}
                                </Link>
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
                                <Link href={`/admin/datasets/divisions/${encodeURIComponent(row.id)}`} className="hover:text-primary hover:underline">
                                  {String(row.divisionType ?? '')}
                                  {row.sajdahType ? ` · ${String(row.sajdahType)}` : ''}
                                </Link>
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
                                <Link href={`/admin/datasets/themes/${encodeURIComponent(row.id)}`} className="hover:text-primary hover:underline">
                                  {String(row.themeText ?? '')}
                                </Link>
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
                              <Button variant="ghost" size="icon" asChild className="size-8">
                                <Link
                                  href={`/admin/datasets/${tab}/${encodeURIComponent(row.id)}`}
                                  aria-label={ar ? 'تعديل' : 'Edit'}
                                >
                                  <Pencil className="size-3.5" />
                                </Link>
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
              </>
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

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !deleting && !open && setDeleteTarget(null)}>
        <AlertDialogContent dir={ar ? 'rtl' : 'ltr'}>
          <AlertDialogHeader>
            <AlertDialogTitle>{ar ? 'تأكيد الحذف' : 'Confirm deletion'}</AlertDialogTitle>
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
                void handleConfirmDelete();
              }}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleting ? <Spinner className="size-4" /> : null}
              <span>{ar ? 'حذف' : 'Delete'}</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
