'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  ExternalLink,
  Maximize2,
  Search,
  Sparkles,
  Tag,
  X
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { CiteVerseMenu, EmptyState, PageHeader, StatStrip, StatusAlert } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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
import type {
  PublicTopicDetailResult,
  PublicTopicSummaryRef,
  ResolvedTopicVerseGroup
} from '@/lib/qke-qul-knowledge';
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

  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [verseGroups, setVerseGroups] = useState<ResolvedTopicVerseGroup[]>([]);
  const [hasMoreVerses, setHasMoreVerses] = useState(false);
  const [loadingMoreVerses, setLoadingMoreVerses] = useState(false);
  const [relatedTopics, setRelatedTopics] = useState<PublicTopicSummaryRef[]>([]);
  const [parentTopic, setParentTopic] = useState<PublicTopicSummaryRef | null>(null);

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

  useEffect(() => {
    if (!selected) {
      setVerseGroups([]);
      setHasMoreVerses(false);
      setRelatedTopics([]);
      setParentTopic(null);
      setDetailError(null);
      return;
    }

    const topicId = selected.id;
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError(null);
    setVerseGroups([]);
    setRelatedTopics([]);
    setParentTopic(null);
    setHasMoreVerses(false);

    async function loadDetail() {
      try {
        const res = await fetch(
          `/v1/knowledge/topics/${encodeURIComponent(topicId)}?offset=0&limit=24`,
          { signal: controller.signal, cache: 'no-store' }
        );
        if (!res.ok) throw new Error('Failed');
        const data = (await res.json()) as PublicTopicDetailResult;
        setVerseGroups(data.verseGroups ?? []);
        setHasMoreVerses(Boolean(data.hasMore));
        setRelatedTopics(data.relatedTopics ?? []);
        setParentTopic(data.parentTopic ?? null);
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return;
        setDetailError(ar ? 'تعذر تحميل نص الآيات المرتبطة.' : 'Could not load linked verse texts.');
      } finally {
        setDetailLoading(false);
      }
    }

    void loadDetail();
    return () => controller.abort();
  }, [selected, ar]);

  async function loadMoreVersesInSheet() {
    if (!selected || loadingMoreVerses || !hasMoreVerses) return;
    setLoadingMoreVerses(true);
    try {
      const res = await fetch(
        `/v1/knowledge/topics/${encodeURIComponent(selected.id)}?offset=${verseGroups.length}&limit=24`,
        { cache: 'no-store' }
      );
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as PublicTopicDetailResult;
      setVerseGroups((prev) => {
        const seen = new Set(prev.map((g) => g.ref));
        const next = (data.verseGroups ?? []).filter((g) => !seen.has(g.ref));
        return [...prev, ...next];
      });
      setHasMoreVerses(Boolean(data.hasMore));
    } catch {
      setDetailError(ar ? 'تعذر تحميل المزيد من الآيات.' : 'Could not load additional verses.');
    } finally {
      setLoadingMoreVerses(false);
    }
  }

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
    <main className="container-shell space-y-5 py-5 sm:space-y-6 sm:py-7 md:py-9">
      <PageHeader
        eyebrow={ar ? 'المعرفة القرآنية · QUL' : 'Quranic Knowledge · QUL'}
        icon={<Tag className="size-3.5" />}
        title={ar ? 'فهرس الموضوعات والأنطولوجيا' : 'Topics & Ontology Index'}
        description={
          ar
            ? 'تصفح الموضوعات القرآنية والمفاهيم الأنطولوجية المستوردة من مجموعة QUL المعتمدة، مع عرض نص الآيات وروابط القارئ.'
            : 'Explore thematic and ontological Quranic topics merged from the approved QUL dataset, complete with full verse text and reader links.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild className="h-11 whitespace-nowrap shrink-0 sm:h-9">
              <Link href="/mutashabihat">{ar ? 'المتشابهات' : 'Mutashabihat'}</Link>
            </Button>
            <Button variant="outline" size="sm" asChild className="h-11 whitespace-nowrap shrink-0 sm:h-9">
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
          className="no-scrollbar inline-flex max-w-full items-center overflow-x-auto rounded-[var(--radius-control)] border border-border bg-surface-secondary/80 p-1"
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
                  'h-10 whitespace-nowrap shrink-0 rounded-[calc(var(--radius-control)-2px)] px-3 text-xs font-medium transition-colors sm:h-7',
                  active
                    ? 'bg-surface-elevated text-foreground shadow-xs'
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
                    className="flex w-full flex-col gap-1 px-4 py-3.5 text-start transition-colors hover:bg-surface-secondary/70 focus-visible:bg-surface-secondary focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between sm:gap-4"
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
                        <p dir="auto" className="line-clamp-2 text-xs leading-5 text-muted-foreground">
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
                className="h-11 gap-1.5 whitespace-nowrap shrink-0 sm:h-8"
              >
                <PrevIcon className="size-3.5" />
                <span>{ar ? 'السابق' : 'Previous'}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page + 1 >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                className="h-11 gap-1.5 whitespace-nowrap shrink-0 sm:h-8"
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
          dir={ar ? 'rtl' : 'ltr'}
          className="flex h-dvh max-h-dvh w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
        >
          {selected && (
            <>
              <SheetHeader className="shrink-0 border-b border-border ps-5 pe-14 py-4 text-start">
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
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    asChild
                    className="h-11 gap-1.5 whitespace-nowrap shrink-0 text-xs sm:h-8"
                  >
                    <Link href={`/topics/${encodeURIComponent(selected.id)}`}>
                      <Maximize2 className="size-3.5" />
                      <span>{ar ? 'فتح الصفحة الكاملة' : 'Open full page'}</span>
                    </Link>
                  </Button>
                  {selectedWiki && (
                    <Button
                      variant="outline"
                      size="sm"
                      asChild
                      className="h-11 gap-1.5 whitespace-nowrap shrink-0 text-xs sm:h-8"
                    >
                      <a href={selectedWiki} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="size-3.5" />
                        <span>{ar ? 'مرجع خارجي' : 'External reference'}</span>
                      </a>
                    </Button>
                  )}
                </div>
              </SheetHeader>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-5 py-4">
                <div className="space-y-5 pb-4">
                  <section className="space-y-2">
                    <h3 className="text-xs font-medium text-muted-foreground">
                      {ar ? 'التعريف والوصف' : 'Description'}
                    </h3>
                    {selected.descriptionClean ? (
                      <p dir="auto" className="whitespace-pre-line text-sm leading-6 text-foreground">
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

                  {(parentTopic || relatedTopics.length > 0) && (
                    <>
                      <Separator />
                      <section className="space-y-2.5">
                        <h3 className="text-xs font-medium text-muted-foreground">
                          {ar ? 'موضوعات مرتبطة' : 'Connected topics'}
                        </h3>
                        <div className="flex flex-wrap gap-1.5">
                          {parentTopic && (
                            <Button
                              variant="outline"
                              size="sm"
                              asChild
                              className="h-11 gap-1.5 whitespace-nowrap shrink-0 text-xs sm:h-8"
                            >
                              <Link href={`/topics/${encodeURIComponent(parentTopic.id)}`}>
                                <span>
                                  {ar ? 'الأصل:' : 'Parent:'}{' '}
                                  {ar && parentTopic.nameAr ? parentTopic.nameAr : parentTopic.nameEn}
                                </span>
                              </Link>
                            </Button>
                          )}
                          {relatedTopics.map((rel) => (
                            <Button
                              key={rel.id}
                              variant="outline"
                              size="sm"
                              asChild
                              className="h-11 whitespace-nowrap shrink-0 text-xs sm:h-8"
                            >
                              <Link href={`/topics/${encodeURIComponent(rel.id)}`}>
                                <span>{ar && rel.nameAr ? rel.nameAr : rel.nameEn}</span>
                              </Link>
                            </Button>
                          ))}
                        </div>
                      </section>
                    </>
                  )}

                  <Separator />

                  <section className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <h3 className="font-medium text-muted-foreground">
                        {ar ? 'الآيات المرتبطة' : 'Linked verses'}
                      </h3>
                      <span className="text-muted-foreground tabular-nums">
                        {formatNumber(selected.ayahs.length)}
                      </span>
                    </div>

                    {detailError && <StatusAlert tone="error" title={detailError} />}

                    {detailLoading ? (
                      <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                        <Spinner className="size-4" />
                        <span>{ar ? 'جاري تحميل نص الآيات...' : 'Loading Quranic verses...'}</span>
                      </div>
                    ) : selected.ayahs.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {ar ? 'لا توجد آيات مسجّلة.' : 'No verses linked yet.'}
                      </p>
                    ) : (
                      <div className="divide-y divide-border rounded-[var(--radius-card)] border border-border">
                        {verseGroups.map((group) => {
                          const surahMeta = group.surahNumber ? getSurahMeta(group.surahNumber) : null;
                          const targetHref = group.surahNumber
                            ? `/quran?surah=${group.surahNumber}&ayah=${group.ayahFrom ?? 1}`
                            : null;

                          return (
                            <article key={group.ref} className="space-y-2.5 p-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                                <span className="flex items-center gap-2">
                                  {surahMeta && (
                                    <span className="font-medium text-foreground">
                                      {ar ? `سورة ${surahMeta.nameAr}` : `Surah ${surahMeta.nameEn}`}
                                    </span>
                                  )}
                                  {surahMeta && <span aria-hidden="true">·</span>}
                                  <span className="font-mono tabular-nums" dir="ltr">
                                    {group.ref}
                                  </span>
                                </span>

                                <div className="flex items-center gap-1">
                                  {group.verses.length === 1 && group.verses[0] && (
                                    <CiteVerseMenu
                                      surah={group.verses[0].surahNumber}
                                      ayah={group.verses[0].ayahNumber}
                                      text={group.verses[0].text}
                                      locale={locale}
                                      variant="icon"
                                    />
                                  )}
                                  {targetHref && (
                                    <Link
                                      href={targetHref}
                                      className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap shrink-0 rounded-[var(--radius-control)] px-2 sm:min-h-8 font-medium text-primary hover:bg-muted/50"
                                    >
                                      <BookOpenText className="size-3.5" />
                                      <span>{ar ? 'فتح الآية' : 'Open'}</span>
                                    </Link>
                                  )}
                                </div>
                              </div>

                              {group.verses.length > 0 ? (
                                <div className="space-y-2">
                                  {group.verses.map((v) => (
                                    <p
                                      key={`${v.surahNumber}:${v.ayahNumber}`}
                                      dir="rtl"
                                      className="quran-text text-lg leading-[2.15] text-foreground sm:text-xl"
                                    >
                                      {v.text}{' '}
                                      <span className="inline-block font-mono text-xs text-muted-foreground tabular-nums">
                                        ﴿{formatNumber(v.ayahNumber)}﴾
                                      </span>
                                    </p>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-muted-foreground">
                                  {ar
                                    ? 'افتح الآية في القارئ لعرض النص الكامل.'
                                    : 'Open in reader to view full verse text.'}
                                </p>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}

                    {hasMoreVerses && (
                      <div className="flex justify-center pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={loadingMoreVerses}
                          onClick={() => void loadMoreVersesInSheet()}
                          className="h-11 w-full gap-2 whitespace-nowrap sm:h-9"
                        >
                          {loadingMoreVerses && <Spinner className="size-3.5" />}
                          <span>
                            {loadingMoreVerses
                              ? ar
                                ? 'جاري التحميل...'
                                : 'Loading...'
                              : ar
                                ? `عرض المزيد (${formatNumber(selected.ayahs.length - verseGroups.length)} متبقية)`
                                : `Load more (${formatNumber(selected.ayahs.length - verseGroups.length)} remaining)`}
                          </span>
                        </Button>
                      </div>
                    )}
                  </section>
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </main>
  );
}
