'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpenText, Layers, Search, X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { EmptyState, PageHeader, StatStrip, StatusAlert } from '@/components/shared';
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
import { getSurahMeta } from '@/lib/qke-surahs';
import { cn } from '@/lib/utils';

export type PublicDivisionItem = {
  id: string;
  divisionType: string;
  divisionNumber: number;
  surahRukuNumber: number | null;
  sajdahType: string | null;
  versesCount: number;
  firstVerseKey: string;
  lastVerseKey: string;
  notes: string | null;
};

export type PublicThemeItem = {
  id: string;
  themeText: string;
  surahNumber: number;
  ayahFrom: number;
  ayahTo: number;
  keywords: string;
  totalAyahs: number;
  notes: string | null;
  status: string;
};

type TabKey = 'juz' | 'hizb' | 'manzil' | 'rub' | 'ruku' | 'sajda' | 'themes';

const PAGE_SIZE = 30;

function verseLink(verseKey: string): string {
  const [s, a] = verseKey.split(':');
  return `/quran?surah=${encodeURIComponent(s ?? '1')}&ayah=${encodeURIComponent(a ?? '1')}`;
}

function surahLabel(verseKey: string, ar: boolean): string {
  const num = Number(verseKey.split(':')[0]);
  const meta = getSurahMeta(num);
  return meta ? (ar ? meta.nameAr : meta.nameEn) : '';
}

export function DivisionsExplorer({
  locale,
  initialDivisions,
  initialTotal,
  counts,
  publishedThemes
}: {
  locale: string;
  initialDivisions: PublicDivisionItem[];
  initialTotal: number;
  counts: Record<string, number>;
  publishedThemes: PublicThemeItem[];
}) {
  const ar = locale === 'ar';
  const [tab, setTab] = useState<TabKey>('juz');
  const [items, setItems] = useState<PublicDivisionItem[]>(initialDivisions);
  const [total, setTotal] = useState<number>(initialTotal);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(0);
      setQuery(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!initialized) {
      setInitialized(true);
      return;
    }
    if (tab === 'themes') return;
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          type: tab,
          limit: String(PAGE_SIZE),
          offset: String(page * PAGE_SIZE)
        });
        if (query) params.set('q', query);
        const res = await fetch(`/v1/knowledge/divisions?${params.toString()}`, {
          signal: controller.signal
        });
        if (!res.ok) throw new Error('Failed');
        const data = (await res.json()) as { total: number; items: PublicDivisionItem[] };
        setItems(data.items ?? []);
        setTotal(Number(data.total ?? 0));
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return;
        setError(ar ? 'تعذر تحميل بيانات التقسيمات.' : 'Could not load Quran divisions.');
      } finally {
        setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [tab, query, page, ar, initialized]);

  const tabOptions: { key: TabKey; label: string; count: number }[] = [
    { key: 'juz', label: ar ? 'الأجزاء' : 'Juz', count: counts.juz ?? 30 },
    { key: 'hizb', label: ar ? 'الأحزاب' : 'Hizb', count: counts.hizb ?? 60 },
    { key: 'manzil', label: ar ? 'المنازل' : 'Manzil', count: counts.manzil ?? 7 },
    { key: 'rub', label: ar ? 'الأرباع' : 'Rub', count: counts.rub ?? 240 },
    { key: 'ruku', label: ar ? 'الركوعات' : 'Ruku', count: counts.ruku ?? 558 },
    { key: 'sajda', label: ar ? 'السجدات' : 'Sajda', count: counts.sajda ?? 15 },
    { key: 'themes', label: ar ? 'المحاور التحريرية' : 'Editorial themes', count: publishedThemes.length }
  ];

  const filteredThemes = query
    ? publishedThemes.filter(
        (t) =>
          t.themeText.toLowerCase().includes(query.toLowerCase()) ||
          t.keywords.toLowerCase().includes(query.toLowerCase())
      )
    : publishedThemes;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const PrevIcon = ar ? ArrowRight : ArrowLeft;
  const NextIcon = ar ? ArrowLeft : ArrowRight;

  return (
    <main className="container-shell space-y-5 py-4 sm:space-y-6 sm:py-6 md:py-8">
      <PageHeader
        eyebrow={ar ? 'المعرفة القرآنية · QUL' : 'Quranic Knowledge · QUL'}
        icon={<Layers className="size-3.5" />}
        title={ar ? 'التقسيمات القرآنية والمحاور التحريرية' : 'Quran Divisions & Editorial Themes'}
        description={
          ar
            ? 'دليل شامل للأجزاء والأحزاب والمنازل والأرباع والركوعات ومواضع السجدة، بالإضافة إلى المحاور التحريرية المنشورة.'
            : 'Structured index of Juz, Hizb, Manzil, Rub, Ruku, and Sajda boundaries alongside published editorial themes.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild className="h-10 whitespace-nowrap shrink-0 sm:h-9">
              <Link href="/topics">{ar ? 'الموضوعات' : 'Topics'}</Link>
            </Button>
            <Button variant="outline" size="sm" asChild className="h-10 whitespace-nowrap shrink-0 sm:h-9">
              <Link href="/mutashabihat">{ar ? 'المتشابهات' : 'Mutashabihat'}</Link>
            </Button>
          </div>
        }
      />

      <StatStrip
        items={[
          { label: ar ? 'الأجزاء' : 'Juz', value: counts.juz ?? 0 },
          { label: ar ? 'الأحزاب' : 'Hizb', value: counts.hizb ?? 0 },
          { label: ar ? 'الأرباع' : 'Rub al-Hizb', value: counts.rub ?? 0 },
          { label: ar ? 'مواضع السجدة' : 'Sajda verses', value: counts.sajda ?? 0 }
        ]}
        ariaLabel={ar ? 'إحصائيات التقسيمات' : 'Divisions summary'}
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          dir={ar ? 'rtl' : 'ltr'}
          className="no-scrollbar flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-[var(--radius)] border border-border bg-muted/40 p-1 sm:flex-wrap"
          role="tablist"
          aria-label={ar ? 'نوع التقسيم' : 'Division type'}
        >
          {tabOptions.map((opt) => {
            const active = tab === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(opt.key);
                  setPage(0);
                }}
                className={cn(
                  'h-10 whitespace-nowrap shrink-0 rounded-[calc(var(--radius)-2px)] px-2.5 text-xs font-medium transition-colors sm:h-7 tabular-nums',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {opt.label} ({formatNumber(opt.count)})
              </button>
            );
          })}
        </div>

        <div className="relative flex-1 lg:max-w-xs">
          <Search
            className={cn(
              'pointer-events-none absolute top-1/2 size-4 -translate-y-1/2 text-muted-foreground',
              ar ? 'right-3' : 'left-3'
            )}
          />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={ar ? 'ابحث برقم الآية...' : 'Filter by verse key...'}
            className={cn('h-11 sm:h-9', ar ? 'pr-9 pl-9' : 'pl-9 pr-9')}
            aria-label={ar ? 'تصفية التقسيمات' : 'Filter divisions'}
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              className={cn(
                'absolute top-1/2 -translate-y-1/2 rounded p-2 text-muted-foreground hover:text-foreground',
                ar ? 'left-1.5' : 'right-1.5'
              )}
              aria-label={ar ? 'مسح البحث' : 'Clear search'}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {error && <StatusAlert tone="error" title={error} />}

      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {tab === 'themes'
              ? `${formatNumber(filteredThemes.length)} ${ar ? 'محور منشور' : 'published themes'}`
              : `${formatNumber(total)} ${ar ? 'نطاق' : total === 1 ? 'division' : 'divisions'}`}
          </span>
          {loading && (
            <span className="inline-flex items-center gap-1.5">
              <Spinner className="size-3.5" />
              <span>{ar ? 'جاري التحميل...' : 'Loading...'}</span>
            </span>
          )}
        </div>

        {tab === 'themes' ? (
          filteredThemes.length === 0 ? (
            <EmptyState
              icon={<Layers className="size-5" />}
              title={ar ? 'لا توجد محاور تحريرية منشورة بعد' : 'No published editorial themes yet'}
              description={
                ar
                  ? 'بيانات ayah-theme الخارجية مجمّدة مؤقتاً بانتظار الإذن. يمكن للمشرفين إضافة محاور تحريرية أصلية من لوحة إدارة مجموعات البيانات.'
                  : 'External ayah-theme data remains held pending permission. Administrators can publish original editorial themes from the Datasets workbench.'
              }
            />
          ) : (
            <ul className="divide-y divide-border">
              {filteredThemes.map((t) => {
                const surah = getSurahMeta(t.surahNumber);
                return (
                  <li key={t.id} className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-sm font-medium text-foreground">{t.themeText}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {[
                          surah ? (ar ? surah.nameAr : surah.nameEn) : `Surah ${t.surahNumber}`,
                          `${t.surahNumber}:${t.ayahFrom}–${t.ayahTo}`,
                          `${formatNumber(t.totalAyahs)} ${ar ? 'آية' : 'ayahs'}`,
                          t.keywords || null
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <Button variant="ghost" size="sm" asChild className="h-9 shrink-0 gap-1.5 text-primary sm:h-8">
                      <Link href={`/quran?surah=${t.surahNumber}&ayah=${t.ayahFrom}`}>
                        <BookOpenText className="size-3.5" />
                        <span>{ar ? 'قراءة' : 'Read'}</span>
                      </Link>
                    </Button>
                  </li>
                );
              })}
            </ul>
          )
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Layers className="size-5" />}
            title={ar ? 'لا توجد سجلات مطابقة' : 'No matching divisions'}
          />
        ) : (
          <>
            <ul className="divide-y divide-border md:hidden">
              {items.map((row) => (
                <li key={row.id} className="space-y-2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                      #{formatNumber(row.divisionNumber)}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatNumber(row.versesCount)} {ar ? 'آية' : 'verses'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    <Link
                      href={verseLink(row.firstVerseKey)}
                      className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
                    >
                      <BookOpenText className="size-3.5" />
                      <span className="font-mono tabular-nums">{row.firstVerseKey}</span>
                      <span className="text-muted-foreground">{surahLabel(row.firstVerseKey, ar)}</span>
                    </Link>
                    <span className="text-muted-foreground">→</span>
                    <Link
                      href={verseLink(row.lastVerseKey)}
                      className="inline-flex items-center gap-1.5 text-foreground hover:text-primary hover:underline"
                    >
                      <span className="font-mono tabular-nums">{row.lastVerseKey}</span>
                      <span className="text-muted-foreground">{surahLabel(row.lastVerseKey, ar)}</span>
                    </Link>
                  </div>
                  {(row.sajdahType || row.surahRukuNumber != null || row.notes) && (
                    <p className="text-xs text-muted-foreground">
                      {[
                        tab === 'sajda' && row.sajdahType
                          ? row.sajdahType === 'required'
                            ? ar
                              ? 'واجبة'
                              : 'Required'
                            : ar
                              ? 'مستحبة'
                              : 'Optional'
                          : null,
                        tab === 'ruku' && row.surahRukuNumber != null
                          ? `${ar ? 'ركوع السورة' : 'Surah ruku'} ${formatNumber(row.surahRukuNumber)}`
                          : null,
                        row.notes
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="whitespace-nowrap">{ar ? 'الرقم' : 'Number'}</TableHead>
                    <TableHead className="whitespace-nowrap">{ar ? 'أول آية' : 'First verse'}</TableHead>
                    <TableHead className="whitespace-nowrap">{ar ? 'آخر آية' : 'Last verse'}</TableHead>
                    <TableHead className="whitespace-nowrap text-end">{ar ? 'عدد الآيات' : 'Verses'}</TableHead>
                    {tab === 'sajda' && (
                      <TableHead className="whitespace-nowrap">{ar ? 'حكم السجدة' : 'Sajda ruling'}</TableHead>
                    )}
                    {tab === 'ruku' && (
                      <TableHead className="whitespace-nowrap text-end">{ar ? 'ترتيب السورة' : 'Surah ruku'}</TableHead>
                    )}
                    <TableHead className="whitespace-nowrap">{ar ? 'ملاحظات' : 'Notes'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="whitespace-nowrap font-mono text-xs font-medium tabular-nums text-foreground">
                        {formatNumber(row.divisionNumber)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">
                        <Link
                          href={verseLink(row.firstVerseKey)}
                          className="inline-flex items-center gap-1.5 text-primary hover:underline"
                        >
                          <BookOpenText className="size-3.5" />
                          <span className="font-mono tabular-nums">{row.firstVerseKey}</span>
                          <span className="text-muted-foreground">{surahLabel(row.firstVerseKey, ar)}</span>
                        </Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">
                        <Link
                          href={verseLink(row.lastVerseKey)}
                          className="inline-flex items-center gap-1.5 text-foreground hover:text-primary hover:underline"
                        >
                          <span className="font-mono tabular-nums">{row.lastVerseKey}</span>
                          <span className="text-muted-foreground">{surahLabel(row.lastVerseKey, ar)}</span>
                        </Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-foreground">
                        {formatNumber(row.versesCount)}
                      </TableCell>
                      {tab === 'sajda' && (
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {row.sajdahType === 'required'
                            ? ar
                              ? 'واجبة'
                              : 'Required'
                            : row.sajdahType === 'optional'
                              ? ar
                                ? 'مستحبة'
                                : 'Optional'
                              : '—'}
                        </TableCell>
                      )}
                      {tab === 'ruku' && (
                        <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-muted-foreground">
                          {row.surahRukuNumber == null ? '—' : formatNumber(row.surahRukuNumber)}
                        </TableCell>
                      )}
                      <TableCell className="max-w-xs truncate text-xs text-muted-foreground">
                        {row.notes || '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}

        {tab !== 'themes' && total > PAGE_SIZE && (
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
    </main>
  );
}
