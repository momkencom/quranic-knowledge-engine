'use client';

import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  ExternalLink,
  Search,
  Tag,
  X
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { CiteVerseMenu, EmptyState, PageHeader, StatusAlert } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import { formatNumber } from '@/lib/format';
import type { PublicTopicDetailResult, ResolvedTopicVerseGroup } from '@/lib/qke-qul-knowledge';
import { getSurahMeta } from '@/lib/qke-surahs';
import { cn } from '@/lib/utils';

function safeExternalHref(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function TopicDetailView({
  locale,
  initialDetail
}: {
  locale: string;
  initialDetail: PublicTopicDetailResult;
}) {
  const ar = locale === 'ar';
  const BackArrow = ar ? ArrowRight : ArrowLeft;
  const { topic, parentTopic, relatedTopics } = initialDetail;

  const [verseGroups, setVerseGroups] = useState<ResolvedTopicVerseGroup[]>(initialDetail.verseGroups);
  const [hasMore, setHasMore] = useState<boolean>(initialDetail.hasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [verseFilter, setVerseFilter] = useState('');

  const wikiHref = safeExternalHref(topic.wikiLink);
  const primaryTitle = ar && topic.nameAr ? topic.nameAr : topic.nameEn;
  const secondaryTitle = topic.nameAr && topic.nameEn ? (ar ? topic.nameEn : topic.nameAr) : null;

  const metaParts = [
    topic.isThematic ? (ar ? 'موضوعي' : 'Thematic') : null,
    topic.isOntology ? (ar ? 'أنطولوجي' : 'Ontology') : null,
    topic.topicId ? `#${formatNumber(topic.topicId)}` : null,
    `${formatNumber(initialDetail.totalRefs)} ${ar ? 'آية مرتبطة' : initialDetail.totalRefs === 1 ? 'linked verse' : 'linked verses'}`
  ].filter(Boolean);

  const normalizedFilter = verseFilter.trim().toLowerCase();
  const filteredGroups = useMemo(() => {
    if (!normalizedFilter) return verseGroups;
    return verseGroups.filter((group) => {
      if (group.ref.toLowerCase().includes(normalizedFilter)) return true;
      const meta = group.surahNumber ? getSurahMeta(group.surahNumber) : null;
      if (
        meta &&
        (meta.nameAr.includes(verseFilter.trim()) || meta.nameEn.toLowerCase().includes(normalizedFilter))
      ) {
        return true;
      }
      return group.verses.some((v) => v.text.includes(verseFilter.trim()));
    });
  }, [verseGroups, normalizedFilter, verseFilter]);

  async function loadMoreVerses() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLoadError(null);
    try {
      const nextOffset = verseGroups.length;
      const res = await fetch(
        `/v1/knowledge/topics/${encodeURIComponent(topic.id)}?offset=${nextOffset}&limit=24`,
        { cache: 'no-store' }
      );
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as PublicTopicDetailResult;
      setVerseGroups((prev) => {
        const seen = new Set(prev.map((g) => g.ref));
        const additions = (data.verseGroups ?? []).filter((g) => !seen.has(g.ref));
        return [...prev, ...additions];
      });
      setHasMore(Boolean(data.hasMore));
    } catch {
      setLoadError(ar ? 'تعذر تحميل بقية الآيات.' : 'Could not load additional verses.');
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <main className="container-shell space-y-5 py-4 sm:space-y-6 sm:py-6 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" asChild className="h-10 gap-1.5 whitespace-nowrap shrink-0 sm:h-9">
          <Link href="/topics">
            <BackArrow className="size-4" />
            <span>{ar ? 'كل الموضوعات' : 'All topics'}</span>
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {parentTopic && (
            <Button variant="outline" size="sm" asChild className="h-10 whitespace-nowrap shrink-0 sm:h-9">
              <Link href={`/topics/${encodeURIComponent(parentTopic.id)}`}>
                <span>
                  {ar ? 'الأصل:' : 'Parent:'}{' '}
                  {ar && parentTopic.nameAr ? parentTopic.nameAr : parentTopic.nameEn}
                </span>
              </Link>
            </Button>
          )}
          {wikiHref && (
            <Button variant="outline" size="sm" asChild className="h-10 gap-1.5 whitespace-nowrap shrink-0 sm:h-9">
              <a href={wikiHref} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-3.5" />
                <span>{ar ? 'مرجع خارجي' : 'External reference'}</span>
              </a>
            </Button>
          )}
        </div>
      </div>

      <PageHeader
        eyebrow={metaParts.join(' · ')}
        icon={<Tag className="size-3.5" />}
        title={primaryTitle}
        description={secondaryTitle ?? undefined}
      />

      <Card className="space-y-5 p-5 sm:p-6">
        <section className="space-y-2">
          <h2 className="text-xs font-medium text-muted-foreground">
            {ar ? 'التعريف والوصف' : 'Description'}
          </h2>
          {topic.descriptionClean ? (
            <p dir="auto" className="max-w-3xl whitespace-pre-line text-sm leading-7 text-foreground sm:text-base">
              {topic.descriptionClean}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {ar ? 'لا يوجد وصف نصي مرفق لهذا الموضوع.' : 'No plain-text description is attached to this topic.'}
            </p>
          )}
        </section>

        {relatedTopics.length > 0 && (
          <>
            <Separator />
            <section className="space-y-2.5">
              <h2 className="text-xs font-medium text-muted-foreground">
                {ar ? 'موضوعات ذات صلة' : 'Related topics'}
              </h2>
              <div className="flex flex-wrap gap-2">
                {relatedTopics.map((rel) => (
                  <Button
                    key={rel.id}
                    variant="outline"
                    size="sm"
                    asChild
                    className="h-9 whitespace-nowrap shrink-0 text-xs sm:h-8"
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
      </Card>

      <Card className="overflow-hidden p-0">
        <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-foreground">
              {ar ? 'الآيات القرآنية المرتبطة' : 'Linked Quranic verses'}
            </h2>
            <p className="text-xs text-muted-foreground tabular-nums">
              {ar
                ? `عرض ${formatNumber(filteredGroups.length)} من أصل ${formatNumber(initialDetail.totalRefs)} موضع`
                : `Showing ${formatNumber(filteredGroups.length)} of ${formatNumber(initialDetail.totalRefs)} linked references`}
            </p>
          </div>

          {verseGroups.length > 4 && (
            <div className="relative w-full sm:max-w-xs">
              <Search
                className={cn(
                  'pointer-events-none absolute top-1/2 size-4 -translate-y-1/2 text-muted-foreground',
                  ar ? 'right-3' : 'left-3'
                )}
              />
              <Input
                value={verseFilter}
                onChange={(e) => setVerseFilter(e.target.value)}
                placeholder={ar ? 'تصفية بالسورة أو نص الآية...' : 'Filter loaded verses...'}
                className={cn('h-10 sm:h-8', ar ? 'pr-9 pl-9' : 'pl-9 pr-9')}
                aria-label={ar ? 'تصفية الآيات' : 'Filter loaded verses'}
              />
              {verseFilter && (
                <button
                  type="button"
                  onClick={() => setVerseFilter('')}
                  className={cn(
                    'absolute top-1/2 -translate-y-1/2 rounded p-1.5 text-muted-foreground hover:text-foreground',
                    ar ? 'left-1.5' : 'right-1.5'
                  )}
                  aria-label={ar ? 'مسح التصفية' : 'Clear filter'}
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {loadError && (
          <div className="p-4">
            <StatusAlert tone="error" title={loadError} />
          </div>
        )}

        {filteredGroups.length === 0 ? (
          <EmptyState
            icon={<BookOpenText className="size-5" />}
            title={ar ? 'لا توجد آيات مطابقة' : 'No matching verses'}
            description={
              verseFilter
                ? ar
                  ? 'جرّب تعديل نص التصفية أو تحميل بقية الآيات.'
                  : 'Try adjusting your filter or loading remaining verses.'
                : ar
                  ? 'لا توجد آيات مسجلة لهذا الموضوع حالياً.'
                  : 'No verses are linked to this topic yet.'
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {filteredGroups.map((group) => {
              const surahMeta = group.surahNumber ? getSurahMeta(group.surahNumber) : null;
              const targetAyah = group.ayahFrom ?? 1;
              const targetHref = group.surahNumber
                ? `/quran?surah=${group.surahNumber}&ayah=${targetAyah}`
                : null;

              return (
                <article key={group.ref} className="space-y-3 px-5 py-5 transition-colors hover:bg-muted/25">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <div className="flex flex-wrap items-center gap-2">
                      {surahMeta && (
                        <span className="font-semibold text-foreground">
                          {ar ? `سورة ${surahMeta.nameAr}` : `Surah ${surahMeta.nameEn}`}
                        </span>
                      )}
                      {surahMeta && <span aria-hidden="true">·</span>}
                      <span className="font-mono tabular-nums" dir="ltr">
                        {group.ref}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {group.verses.length === 1 && group.verses[0] && (
                        <CiteVerseMenu
                          surah={group.verses[0].surahNumber}
                          ayah={group.verses[0].ayahNumber}
                          text={group.verses[0].text}
                          locale={locale}
                          variant="link"
                        />
                      )}
                      {targetHref && (
                        <Button
                          variant="ghost"
                          size="sm"
                          asChild
                          className="h-9 gap-1.5 whitespace-nowrap shrink-0 px-2.5 text-xs text-primary sm:h-7"
                        >
                          <Link href={targetHref}>
                            <BookOpenText className="size-3.5" />
                            <span>{ar ? 'فتح في القارئ' : 'Open in reader'}</span>
                          </Link>
                        </Button>
                      )}
                    </div>
                  </div>

                  {group.verses.length > 0 ? (
                    <div className="space-y-3">
                      {group.verses.map((v) => (
                        <div key={`${v.surahNumber}:${v.ayahNumber}`} className="space-y-1.5">
                          <p
                            dir="rtl"
                            className="quran-text text-xl leading-[2.25] text-foreground sm:text-2xl"
                          >
                            {v.text}{' '}
                            <span className="inline-block font-mono text-sm text-muted-foreground tabular-nums">
                              ﴿{formatNumber(v.ayahNumber)}﴾
                            </span>
                          </p>
                          {group.verses.length > 1 && (
                            <div className="flex items-center justify-end gap-2">
                              <CiteVerseMenu
                                surah={v.surahNumber}
                                ayah={v.ayahNumber}
                                text={v.text}
                                locale={locale}
                                variant="link"
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {ar
                        ? 'تعذر استرجاع نص الآية من طبعة العرض؛ افتحها مباشرة في القارئ.'
                        : 'Verse text unavailable locally; open in reader to inspect.'}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {hasMore && (
          <div className="flex items-center justify-center border-t border-border p-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loadingMore}
              onClick={() => void loadMoreVerses()}
              className="h-10 gap-2 whitespace-nowrap shrink-0 sm:h-9"
            >
              {loadingMore && <Spinner className="size-3.5" />}
              <span>
                {loadingMore
                  ? ar
                    ? 'جاري تحميل المزيد...'
                    : 'Loading more verses...'
                  : ar
                    ? `عرض المزيد (${formatNumber(initialDetail.totalRefs - verseGroups.length)} متبقية)`
                    : `Load more verses (${formatNumber(initialDetail.totalRefs - verseGroups.length)} remaining)`}
              </span>
            </Button>
          </div>
        )}
      </Card>
    </main>
  );
}
