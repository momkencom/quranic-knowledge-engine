'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpenText, GitCompareArrows, Search, X } from 'lucide-react';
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

export type PublicMutashabihatItem = {
  id: string;
  phraseKey: string;
  sourceVerseKey: string;
  wordFrom: number;
  wordTo: number;
  surahsCount: number;
  ayahsCount: number;
  occurrencesCount: number;
  ayahRanges: Record<string, unknown>;
  labelAr: string | null;
  notes: string | null;
  status: string;
};

export type PublicSimilarItem = {
  id: string;
  verseKey: string;
  surahNumber: number;
  ayahNumber: number;
  matchedAyahKey: string;
  matchedSurahNumber: number;
  matchedAyahNumber: number;
  matchedWordsCount: number;
  coverage: number;
  score: number;
  status: string;
};

type ActiveTab = 'mutashabihat' | 'similar';
const PAGE_SIZE = 25;

function verseLink(verseKey: string): string {
  const [s, a] = verseKey.split(':');
  return `/quran?surah=${encodeURIComponent(s ?? '1')}&ayah=${encodeURIComponent(a ?? '1')}`;
}

function surahLabel(verseKey: string, ar: boolean): string {
  const num = Number(verseKey.split(':')[0]);
  const meta = getSurahMeta(num);
  if (!meta) return '';
  return ar ? meta.nameAr : meta.nameEn;
}

export function MutashabihatExplorer({
  locale,
  initialMutashabihat,
  initialMutashabihatTotal,
  initialSimilar,
  initialSimilarTotal
}: {
  locale: string;
  initialMutashabihat: PublicMutashabihatItem[];
  initialMutashabihatTotal: number;
  initialSimilar: PublicSimilarItem[];
  initialSimilarTotal: number;
}) {
  const ar = locale === 'ar';
  const [tab, setTab] = useState<ActiveTab>('mutashabihat');
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [mutItems, setMutItems] = useState<PublicMutashabihatItem[]>(initialMutashabihat);
  const [mutTotal, setMutTotal] = useState(initialMutashabihatTotal);
  const [simItems, setSimItems] = useState<PublicSimilarItem[]>(initialSimilar);
  const [simTotal, setSimTotal] = useState(initialSimilarTotal);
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
        const res = await fetch(`/v1/knowledge/${tab}?${params.toString()}`, {
          signal: controller.signal
        });
        if (!res.ok) throw new Error('Failed');
        const data = (await res.json()) as {
          total: number;
          items: PublicMutashabihatItem[] | PublicSimilarItem[];
        };
        if (tab === 'mutashabihat') {
          setMutItems(data.items as PublicMutashabihatItem[]);
          setMutTotal(Number(data.total ?? 0));
        } else {
          setSimItems(data.items as PublicSimilarItem[]);
          setSimTotal(Number(data.total ?? 0));
        }
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return;
        setError(ar ? 'تعذر تحميل البيانات.' : 'Could not load records.');
      } finally {
        setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [tab, query, page, ar, initialized]);

  const currentTotal = tab === 'mutashabihat' ? mutTotal : simTotal;
  const totalPages = Math.max(1, Math.ceil(currentTotal / PAGE_SIZE));
  const PrevIcon = ar ? ArrowRight : ArrowLeft;
  const NextIcon = ar ? ArrowLeft : ArrowRight;

  return (
    <main className="container-shell space-y-5 py-4 sm:space-y-6 sm:py-6 md:py-8">
      <PageHeader
        eyebrow={ar ? 'المعرفة القرآنية · QUL' : 'Quranic Knowledge · QUL'}
        icon={<GitCompareArrows className="size-3.5" />}
        title={ar ? 'المتشابهات والآيات المتماثلة' : 'Mutashabihat & Similar Ayahs'}
        description={
          ar
            ? 'قارن العبارات المتشابهة لفظياً وأزواج الآيات المتقابلة بدرجات التطابق والتغطية، وانتقل مباشرةً إلى الآية في القارئ.'
            : 'Compare recurring Mutashabihat phrase groups and matching verse pairs with coverage and similarity scores linked directly to the Quran reader.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild className="h-10 whitespace-nowrap shrink-0 sm:h-9">
              <Link href="/topics">{ar ? 'الموضوعات' : 'Topics'}</Link>
            </Button>
            <Button variant="outline" size="sm" asChild className="h-10 whitespace-nowrap shrink-0 sm:h-9">
              <Link href="/divisions">{ar ? 'التقسيمات' : 'Divisions'}</Link>
            </Button>
          </div>
        }
      />

      <StatStrip
        items={[
          { label: ar ? 'مجموعات المتشابهات' : 'Mutashabihat groups', value: initialMutashabihatTotal },
          { label: ar ? 'أزواج الآيات المتشابهة' : 'Similar ayah pairs', value: initialSimilarTotal },
          {
            label: ar ? 'النتائج الحالية' : 'Current results',
            value: currentTotal
          },
          {
            label: ar ? 'الوضع النشط' : 'Active view',
            value: tab === 'mutashabihat' ? (ar ? 'متشابهات' : 'Phrases') : (ar ? 'أزواج آيات' : 'Pairs')
          }
        ]}
        ariaLabel={ar ? 'ملخص المتشابهات' : 'Mutashabihat summary'}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          dir={ar ? 'rtl' : 'ltr'}
          className="no-scrollbar inline-flex max-w-full items-center overflow-x-auto rounded-[var(--radius)] border border-border bg-muted/40 p-1"
          role="tablist"
          aria-label={ar ? 'نوع المقارنة' : 'Comparison view'}
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'mutashabihat'}
            onClick={() => {
              setTab('mutashabihat');
              setPage(0);
            }}
            className={cn(
              'h-10 whitespace-nowrap shrink-0 rounded-[calc(var(--radius)-2px)] px-3 text-xs font-medium transition-colors sm:h-7 tabular-nums',
              tab === 'mutashabihat'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {ar
              ? `عبارات المتشابهات (${formatNumber(mutTotal)})`
              : `Mutashabihat phrases (${formatNumber(mutTotal)})`}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'similar'}
            onClick={() => {
              setTab('similar');
              setPage(0);
            }}
            className={cn(
              'h-10 whitespace-nowrap shrink-0 rounded-[calc(var(--radius)-2px)] px-3 text-xs font-medium transition-colors sm:h-7 tabular-nums',
              tab === 'similar'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {ar
              ? `الآيات المتشابهة (${formatNumber(simTotal)})`
              : `Similar ayahs (${formatNumber(simTotal)})`}
          </button>
        </div>

        <div className="relative flex-1 sm:max-w-sm">
          <Search
            className={cn(
              'pointer-events-none absolute top-1/2 size-4 -translate-y-1/2 text-muted-foreground',
              ar ? 'right-3' : 'left-3'
            )}
          />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={
              ar ? 'ابحث برقم الآية (مثل 2:25) أو المفتاح...' : 'Search by verse key (e.g. 2:25) or phrase key...'
            }
            className={cn('h-11 sm:h-9', ar ? 'pr-9 pl-9' : 'pl-9 pr-9')}
            aria-label={ar ? 'بحث في المتشابهات' : 'Search Mutashabihat'}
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
            {ar
              ? `${formatNumber(currentTotal)} سجل`
              : `${formatNumber(currentTotal)} ${currentTotal === 1 ? 'record' : 'records'}`}
          </span>
          {loading && (
            <span className="inline-flex items-center gap-1.5">
              <Spinner className="size-3.5" />
              <span>{ar ? 'جاري التحميل...' : 'Loading...'}</span>
            </span>
          )}
        </div>

        {tab === 'mutashabihat' ? (
          mutItems.length === 0 ? (
            <EmptyState
              icon={<GitCompareArrows className="size-5" />}
              title={ar ? 'لا توجد عبارات مطابقة' : 'No matching phrase groups'}
            />
          ) : (
            <>
              <ul className="divide-y divide-border md:hidden">
                {mutItems.map((row) => {
                  const rangeKeys = Object.keys(row.ayahRanges ?? {}).slice(0, 4);
                  return (
                    <li key={row.id} className="space-y-2 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-mono text-xs font-medium text-foreground tabular-nums">
                            {row.phraseKey}
                          </p>
                          {row.labelAr && (
                            <p className="font-arabic mt-0.5 text-sm text-muted-foreground" dir="rtl">
                              {row.labelAr}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                          {formatNumber(row.occurrencesCount)}×
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <Link
                          href={verseLink(row.sourceVerseKey)}
                          className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
                        >
                          <BookOpenText className="size-3.5" />
                          <span className="font-mono tabular-nums">{row.sourceVerseKey}</span>
                          <span className="text-muted-foreground">{surahLabel(row.sourceVerseKey, ar)}</span>
                        </Link>
                        <span className="text-muted-foreground tabular-nums">
                          {ar ? 'كلمات' : 'Words'} {row.wordFrom}–{row.wordTo}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          {formatNumber(row.ayahsCount)} {ar ? 'آية' : 'ayahs'} · {formatNumber(row.surahsCount)}{' '}
                          {ar ? 'سورة' : 'surahs'}
                        </span>
                      </div>
                      {rangeKeys.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5 text-xs">
                          {rangeKeys.map((vk) => (
                            <Link
                              key={vk}
                              href={verseLink(vk)}
                              className="font-mono tabular-nums text-foreground hover:text-primary hover:underline"
                            >
                              {vk}
                            </Link>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="whitespace-nowrap">{ar ? 'المفتاح' : 'Phrase key'}</TableHead>
                      <TableHead className="whitespace-nowrap">{ar ? 'آية المصدر' : 'Source verse'}</TableHead>
                      <TableHead className="whitespace-nowrap">{ar ? 'نطاق الكلمات' : 'Word span'}</TableHead>
                      <TableHead className="whitespace-nowrap text-end">{ar ? 'التكرارات' : 'Occurrences'}</TableHead>
                      <TableHead className="whitespace-nowrap text-end">{ar ? 'الآيات' : 'Ayahs'}</TableHead>
                      <TableHead className="whitespace-nowrap text-end">{ar ? 'السور' : 'Surahs'}</TableHead>
                      <TableHead className="whitespace-nowrap">{ar ? 'المواضع' : 'Sample verses'}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {mutItems.map((row) => {
                      const rangeKeys = Object.keys(row.ayahRanges ?? {}).slice(0, 4);
                      return (
                        <TableRow key={row.id}>
                          <TableCell className="font-mono text-xs tabular-nums text-foreground">
                            <div>{row.phraseKey}</div>
                            {row.labelAr && (
                              <div className="font-arabic mt-0.5 text-xs text-muted-foreground" dir="rtl">
                                {row.labelAr}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            <Link
                              href={verseLink(row.sourceVerseKey)}
                              className="inline-flex items-center gap-1.5 text-primary hover:underline"
                            >
                              <BookOpenText className="size-3.5" />
                              <span className="font-mono tabular-nums">{row.sourceVerseKey}</span>
                              <span className="text-muted-foreground">
                                {surahLabel(row.sourceVerseKey, ar)}
                              </span>
                            </Link>
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                            {row.wordFrom}–{row.wordTo}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-foreground">
                            {formatNumber(row.occurrencesCount)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-muted-foreground">
                            {formatNumber(row.ayahsCount)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-muted-foreground">
                            {formatNumber(row.surahsCount)}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {rangeKeys.length > 0 ? (
                                rangeKeys.map((vk) => (
                                  <Link
                                    key={vk}
                                    href={verseLink(vk)}
                                    className="font-mono tabular-nums text-foreground hover:text-primary hover:underline"
                                  >
                                    {vk}
                                  </Link>
                                ))
                              ) : (
                                <span>—</span>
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
          )
        ) : simItems.length === 0 ? (
          <EmptyState
            icon={<GitCompareArrows className="size-5" />}
            title={ar ? 'لا توجد أزواج مطابقة' : 'No matching verse pairs'}
          />
        ) : (
          <>
            <ul className="divide-y divide-border md:hidden">
              {simItems.map((row) => (
                <li key={row.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <Link
                      href={verseLink(row.verseKey)}
                      className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
                    >
                      <span className="font-mono tabular-nums">{row.verseKey}</span>
                      <span className="text-muted-foreground">{surahLabel(row.verseKey, ar)}</span>
                    </Link>
                    <span className="text-muted-foreground">↔</span>
                    <Link
                      href={verseLink(row.matchedAyahKey)}
                      className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
                    >
                      <span className="font-mono tabular-nums">{row.matchedAyahKey}</span>
                      <span className="text-muted-foreground">{surahLabel(row.matchedAyahKey, ar)}</span>
                    </Link>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
                    <span>
                      {formatNumber(row.matchedWordsCount)} {ar ? 'كلمة مشتركة' : 'shared words'}
                    </span>
                    <span>·</span>
                    <span>
                      {ar ? 'تغطية' : 'Coverage'} {formatNumber(row.coverage)}%
                    </span>
                    <span>·</span>
                    <span className="font-medium text-foreground">
                      {ar ? 'الدرجة' : 'Score'} {formatNumber(row.score)}%
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="whitespace-nowrap">{ar ? 'الآية الأولى' : 'Source verse'}</TableHead>
                    <TableHead className="whitespace-nowrap">{ar ? 'الآية المطابقة' : 'Matched verse'}</TableHead>
                    <TableHead className="whitespace-nowrap text-end">{ar ? 'الكلمات المشتركة' : 'Shared words'}</TableHead>
                    <TableHead className="whitespace-nowrap text-end">{ar ? 'التغطية' : 'Coverage'}</TableHead>
                    <TableHead className="whitespace-nowrap text-end">{ar ? 'الدرجة' : 'Score'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {simItems.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="whitespace-nowrap text-xs">
                        <Link
                          href={verseLink(row.verseKey)}
                          className="inline-flex items-center gap-1.5 text-primary hover:underline"
                        >
                          <span className="font-mono tabular-nums">{row.verseKey}</span>
                          <span className="text-muted-foreground">{surahLabel(row.verseKey, ar)}</span>
                        </Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">
                        <Link
                          href={verseLink(row.matchedAyahKey)}
                          className="inline-flex items-center gap-1.5 text-primary hover:underline"
                        >
                          <span className="font-mono tabular-nums">{row.matchedAyahKey}</span>
                          <span className="text-muted-foreground">
                            {surahLabel(row.matchedAyahKey, ar)}
                          </span>
                        </Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-foreground">
                        {formatNumber(row.matchedWordsCount)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-end font-mono text-xs tabular-nums text-muted-foreground">
                        {formatNumber(row.coverage)}%
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-end font-mono text-xs font-medium tabular-nums text-foreground">
                        {formatNumber(row.score)}%
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}

        {currentTotal > PAGE_SIZE && (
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
