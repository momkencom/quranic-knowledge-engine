'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  ExternalLink,
  Search,
  Sparkles,
  Tag,
  X
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { EmptyState, PageHeader, StatStrip, StatusAlert } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { formatNumber } from '@/lib/format';
import { getSurahMeta } from '@/lib/qke-surahs';
import { cn } from '@/lib/utils';

export type PublicTopicItem = {
  id: string;
  topicId: number | null;
  nameEn: string;
  nameAr: string | null;
  parentId: number | null;
  descriptionClean: string | null;
  wikiLink: string | null;
  isThematic: boolean;
  isOntology: boolean;
  ayahs: string[];
  relatedTopics: number[];
  sourceDatasetKey: string | null;
  status: string;
  updatedAt: string;
};

type TopicKind = 'all' | 'thematic' | 'ontology';

const PAGE_SIZE = 24;

function parseVerseHref(raw: string): { href: string; label: string } | null {
  const first = raw.split('-')[0]?.trim();
  if (!first) return null;
  const match = first.match(/^(\d{1,3}):(\d{1,3})$/);
  if (!match) return null;
  const surah = Number(match[1]);
  const ayah = Number(match[2]);
  if (surah < 1 || surah > 114 || ayah < 1) return null;
  return { href: `/quran?surah=${surah}&ayah=${ayah}`, label: raw.trim() };
}

function safeWikiHref(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function TopicsExplorer({
  locale,
  initialItems,
  initialTotal,
  summary
}: {
  locale: string;
  initialItems: PublicTopicItem[];
  initialTotal: number;
  summary: { topics: number; mutashabihat: number; similarAyahs: number; divisions: number };
}) {
  const ar = locale === 'ar';
  const [items, setItems] = useState<PublicTopicItem[]>(initialItems);
  const [total, setTotal] = useState<number>(initialTotal);
  const [kind, setKind] = useState<TopicKind>('all');
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PublicTopicItem | null>(null);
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
        if (kind !== 'all') params.set('kind', kind);
        const res = await fetch(`/v1/knowledge/topics?${params.toString()}`, {
          signal: controller.signal
        });
        if (!res.ok) throw new Error('Failed to load topics');
        const data = (await res.json()) as { total: number; items: PublicTopicItem[] };
        setItems(data.items ?? []);
        setTotal(Number(data.total ?? 0));
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return;
        setError(ar ? 'تعذر تحميل قائمة الموضوعات القرآنية.' : 'Could not load Quranic topics.');
      } finally {
        setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [query, kind, page, ar, initialized]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const PrevIcon = ar ? ArrowRight : ArrowLeft;
  const NextIcon = ar ? ArrowLeft : ArrowRight;

  const filterOptions: { key: TopicKind; label: string }[] = [
    { key: 'all', label: ar ? 'الكل' : 'All' },
    { key: 'thematic', label: ar ? 'موضوعي' : 'Thematic' },
    { key: 'ontology', label: ar ? 'أنطولوجي' : 'Ontology' }
  ];

  const selectedWiki = safeWikiHref(selected?.wikiLink ?? null);

  return (
    <main className="container-shell space-y-5 py-4 sm:space-y-6 sm:py-6 md:py-8">
      <PageHeader
        eyebrow={ar ? 'المعرفة القرآنية · QUL' : 'Quranic Knowledge · QUL'}
        icon={<Tag className="size-3.5" />}
        title={ar ? 'فهرس الموضوعات والأنطولوجيا' : 'Topics & Ontology Index'}
        description={
          ar
            ? 'تصفح الموضوعات القرآنية والمفاهيم الأنطولوجية المستوردة من مجموعة QUL المعتمدة، مع روابط مباشرة للآيات في القارئ.'
            : 'Explore thematic and ontological Quranic topics merged from the approved QUL dataset, linked directly to verses in the Quran reader.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild className="h-10 whitespace-nowrap shrink-0 sm:h-9">
              <Link href="/mutashabihat">{ar ? 'المتشابهات' : 'Mutashabihat'}</Link>
            </Button>
            <Button variant="outline" size="sm" asChild className="h-10 whitespace-nowrap shrink-0 sm:h-9">
              <Link href="/divisions">{ar ? 'التقسيمات' : 'Divisions'}</Link>
            </Button>
          </div>
        }
      />

      <StatStrip
        items={[
          { label: ar ? 'الموضوعات المنشورة' : 'Published topics', value: summary.topics },
          { label: ar ? 'عبارات المتشابهات' : 'Mutashabihat phrases', value: summary.mutashabihat },
          { label: ar ? 'الآيات المتشابهة' : 'Similar verse pairs', value: summary.similarAyahs },
          { label: ar ? 'التقسيمات القرآنية' : 'Quran divisions', value: summary.divisions }
        ]}
        ariaLabel={ar ? 'إحصائيات المعرفة القرآنية' : 'Quranic knowledge summary'}
      />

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
            placeholder={ar ? 'ابحث باسم الموضوع أو الوصف...' : 'Search topic name or description...'}
            className={cn('h-11 sm:h-9', ar ? 'pr-9 pl-9' : 'pl-9 pr-9')}
            aria-label={ar ? 'بحث في الموضوعات' : 'Search topics'}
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

        <div
          dir={ar ? 'rtl' : 'ltr'}
          className="no-scrollbar inline-flex max-w-full items-center overflow-x-auto rounded-[var(--radius)] border border-border bg-muted/40 p-1"
          role="tablist"
          aria-label={ar ? 'تصفية نوع الموضوع' : 'Filter topic kind'}
        >
          {filterOptions.map((opt) => {
            const active = kind === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setKind(opt.key);
                  setPage(0);
                }}
                className={cn(
                  'h-10 whitespace-nowrap shrink-0 rounded-[calc(var(--radius)-2px)] px-3 text-xs font-medium transition-colors sm:h-7',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && <StatusAlert tone="error" title={error} />}

      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {ar
              ? `${formatNumber(total)} موضوع`
              : `${formatNumber(total)} ${total === 1 ? 'topic' : 'topics'}`}
          </span>
          {loading && (
            <span className="inline-flex items-center gap-1.5">
              <Spinner className="size-3.5" />
              <span>{ar ? 'جاري التحديث...' : 'Updating...'}</span>
            </span>
          )}
        </div>

        {items.length === 0 ? (
          <EmptyState
            icon={<Sparkles className="size-5" />}
            title={ar ? 'لا توجد موضوعات مطابقة' : 'No matching topics'}
            description={
              ar
                ? 'جرّب تعديل عبارة البحث أو التبديل إلى جميع التصنيفات.'
                : 'Try adjusting your search query or switching back to all topic types.'
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {items.map((topic) => {
              const tags: string[] = [];
              if (topic.isThematic) tags.push(ar ? 'موضوعي' : 'Thematic');
              if (topic.isOntology) tags.push(ar ? 'أنطولوجي' : 'Ontology');
              const metaParts = [
                ...tags,
                `${formatNumber(topic.ayahs.length)} ${ar ? 'آية' : topic.ayahs.length === 1 ? 'verse' : 'verses'}`,
                topic.relatedTopics.length > 0
                  ? `${formatNumber(topic.relatedTopics.length)} ${ar ? 'مرتبط' : 'related'}`
                  : null
              ].filter(Boolean);

              return (
                <li key={topic.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(topic)}
                    className="flex w-full flex-col gap-1 px-4 py-3.5 text-start transition-colors hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <span className="text-sm font-medium text-foreground">
                          {ar && topic.nameAr ? topic.nameAr : topic.nameEn}
                        </span>
                        {ar && topic.nameAr && (
                          <span className="text-xs text-muted-foreground" dir="ltr">
                            {topic.nameEn}
                          </span>
                        )}
                        {!ar && topic.nameAr && (
                          <span className="font-arabic text-sm text-muted-foreground" dir="rtl">
                            {topic.nameAr}
                          </span>
                        )}
                      </div>
                      {topic.descriptionClean && (
                        <p className="line-clamp-2 text-xs leading-5 text-muted-foreground">
                          {topic.descriptionClean}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground tabular-nums">
                      <span className="whitespace-nowrap">{metaParts.join(' · ')}</span>
                      <NextIcon className="size-3.5 opacity-60" aria-hidden="true" />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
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

      <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent
          side={ar ? 'left' : 'right'}
          className="flex w-full flex-col gap-0 p-0 sm:max-w-lg"
        >
          {selected && (
            <>
              <SheetHeader className="border-b border-border px-5 py-4 text-start">
                <SheetTitle className="text-lg font-semibold leading-snug text-foreground">
                  {ar && selected.nameAr ? selected.nameAr : selected.nameEn}
                </SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground tabular-nums">
                  {[
                    selected.nameAr && selected.nameEn ? (ar ? selected.nameEn : selected.nameAr) : null,
                    selected.isThematic ? (ar ? 'موضوعي' : 'Thematic') : null,
                    selected.isOntology ? (ar ? 'أنطولوجي' : 'Ontology') : null,
                    selected.topicId ? `#${selected.topicId}` : null
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </SheetDescription>
              </SheetHeader>

              <ScrollArea className="flex-1 px-5 py-4">
                <div className="space-y-5">
                  <section className="space-y-2">
                    <h3 className="text-xs font-medium text-muted-foreground">
                      {ar ? 'التعريف والوصف' : 'Description'}
                    </h3>
                    {selected.descriptionClean ? (
                      <p className="whitespace-pre-line text-sm leading-6 text-foreground">
                        {selected.descriptionClean}
                      </p>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {ar
                          ? 'لا يوجد وصف نصي مرفق لهذا الموضوع.'
                          : 'No plain-text description is attached to this topic.'}
                      </p>
                    )}
                  </section>

                  {selectedWiki && (
                    <div>
                      <Button variant="outline" size="sm" asChild className="h-9 gap-1.5">
                        <a href={selectedWiki} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="size-3.5" />
                          <span>{ar ? 'مرجع خارجي' : 'External reference'}</span>
                        </a>
                      </Button>
                    </div>
                  )}

                  <Separator />

                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <h3 className="font-medium text-muted-foreground">
                        {ar ? 'الآيات المرتبطة' : 'Linked verses'}
                      </h3>
                      <span className="text-muted-foreground tabular-nums">
                        {formatNumber(selected.ayahs.length)}
                      </span>
                    </div>
                    {selected.ayahs.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {ar ? 'لا توجد آيات مسجّلة.' : 'No verses linked yet.'}
                      </p>
                    ) : (
                      <ul className="divide-y divide-border rounded-[var(--radius)] border border-border">
                        {selected.ayahs.slice(0, 80).map((raw) => {
                          const parsed = parseVerseHref(raw);
                          const surahNum = parsed ? Number(raw.split(':')[0]) : NaN;
                          const surahMeta = Number.isFinite(surahNum) ? getSurahMeta(surahNum) : null;
                          if (!parsed) {
                            return (
                              <li key={raw} className="px-3 py-2 text-xs text-muted-foreground tabular-nums">
                                {raw}
                              </li>
                            );
                          }
                          return (
                            <li key={raw}>
                              <Link
                                href={parsed.href}
                                className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs transition-colors hover:bg-muted/40"
                              >
                                <span className="flex items-center gap-2 text-foreground">
                                  <BookOpenText className="size-3.5 text-muted-foreground" />
                                  <span className="font-mono tabular-nums">{parsed.label}</span>
                                  {surahMeta && (
                                    <span className="text-muted-foreground">
                                      {ar ? surahMeta.nameAr : surahMeta.nameEn}
                                    </span>
                                  )}
                                </span>
                                <span className="text-primary">
                                  {ar ? 'فتح الآية' : 'Open'}
                                </span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {selected.ayahs.length > 80 && (
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {ar
                          ? `يُعرض أول 80 من أصل ${formatNumber(selected.ayahs.length)} آية.`
                          : `Showing first 80 of ${formatNumber(selected.ayahs.length)} linked verses.`}
                      </p>
                    )}
                  </section>
                </div>
              </ScrollArea>
            </>
          )}
        </SheetContent>
      </Sheet>
    </main>
  );
}
