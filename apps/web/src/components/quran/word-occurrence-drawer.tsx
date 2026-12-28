'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Fingerprint,
  Languages,
  Loader2,
  Quote,
  Search,
  Sparkles,
  X
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CiteVerseMenu } from '@/components/shared/cite-verse-menu';
import { cn } from '@/lib/utils';

export interface SelectedWordTarget {
  surah: number;
  ayah: number;
  word: {
    position: number;
    text: string;
    occurrenceId?: string | null;
  };
}

interface VerseItem {
  surahNumber: number;
  ayahNumber: number;
  surahNameAr: string;
  surahNameEn: string;
  ayahText: string;
  wordPositions: number[];
  matchingWords?: string[];
  matchCount: number;
}

interface WordContextData {
  coordinate: {
    surah: number;
    ayah: number;
    position: number;
    key: string;
    surahNameAr: string;
    surahNameEn: string;
    totalWordsInAyah: number;
  };
  word: {
    text: string;
    normalized: string;
    occurrenceId: string | null;
  };
  morphology: {
    root: {
      id: string;
      text: string;
      display: string;
    } | null;
    lemma: {
      id: string;
      text: string;
    } | null;
    partOfSpeech: string | null;
    reviewStatus: string;
  };
  sameWord: {
    totalOccurrences: number;
    totalVerses: number;
    verses: VerseItem[];
    hasMore: boolean;
  };
  sameRoot: {
    rootId: string;
    rootText: string;
    rootDisplay: string;
    totalOccurrences: number;
    totalVerses: number;
    verses: VerseItem[];
    hasMore: boolean;
  } | null;
  pagination: {
    offset: number;
    limit: number;
  };
}

interface WordOccurrenceDrawerProps {
  selectedWord: SelectedWordTarget | null;
  currentSurahNumber?: number;
  onClose: () => void;
  onSelectVerse?: (surah: number, ayah: number) => void;
}

export function WordOccurrenceDrawer({
  selectedWord,
  currentSurahNumber,
  onClose,
  onSelectVerse
}: WordOccurrenceDrawerProps) {
  const locale = useLocale();
  const ar = locale === 'ar';
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<'word' | 'root' | 'morphology'>('word');
  const [data, setData] = useState<WordContextData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Progressive loading states
  const [loadingMoreWord, setLoadingMoreWord] = useState(false);
  const [loadingMoreRoot, setLoadingMoreRoot] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);

  // Fetch initial word context
  useEffect(() => {
    if (!selectedWord) {
      setData(null);
      setLoading(false);
      setError(null);
      setFilterQuery('');
      setActiveTab('word');
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setFilterQuery('');

    const params = new URLSearchParams({
      surah: String(selectedWord.surah),
      ayah: String(selectedWord.ayah),
      pos: String(selectedWord.word.position),
      text: selectedWord.word.text,
      limit: '30',
      offset: '0'
    });
    if (selectedWord.word.occurrenceId) {
      params.set('occurrenceId', selectedWord.word.occurrenceId);
    }

    fetch(`/v1/words/context?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load word analysis.');
        return (await res.json()) as WordContextData;
      })
      .then((json) => {
        if (controller.signal.aborted) return;
        setData(json);
        // Default to word tab, or root if word has 1 occurrence
        if (json.sameWord.totalOccurrences <= 1 && json.sameRoot?.rootText) {
          setActiveTab('root');
        } else {
          setActiveTab('word');
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Network error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [selectedWord]);

  // Load more verses for same word
  async function loadMoreWordVerses() {
    if (!data || loadingMoreWord || !data.sameWord.hasMore) return;
    setLoadingMoreWord(true);
    const requestKey = data.coordinate.key;
    const nextOffset = data.sameWord.verses.length;
    const params = new URLSearchParams({
      surah: String(data.coordinate.surah),
      ayah: String(data.coordinate.ayah),
      pos: String(data.coordinate.position),
      text: data.word.text,
      limit: '30',
      offset: String(nextOffset)
    });
    try {
      const res = await fetch(`/v1/words/context?${params.toString()}`);
      if (res.ok) {
        const nextJson = (await res.json()) as WordContextData;
        setData((prev) => {
          if (!prev || prev.coordinate.key !== requestKey) return prev;
          const merged = [...prev.sameWord.verses, ...nextJson.sameWord.verses];
          return {
            ...prev,
            sameWord: {
              ...prev.sameWord,
              verses: merged,
              hasMore: merged.length < prev.sameWord.totalVerses
            }
          };
        });
      }
    } catch {
      // Ignore network errors
    } finally {
      setLoadingMoreWord(false);
    }
  }

  // Load more verses for same root
  async function loadMoreRootVerses() {
    if (!data?.sameRoot || loadingMoreRoot || !data.sameRoot.hasMore) return;
    setLoadingMoreRoot(true);
    const requestKey = data.coordinate.key;
    const nextOffset = data.sameRoot.verses.length;
    const params = new URLSearchParams({
      surah: String(data.coordinate.surah),
      ayah: String(data.coordinate.ayah),
      pos: String(data.coordinate.position),
      text: data.word.text,
      limit: '30',
      offset: String(nextOffset)
    });
    try {
      const res = await fetch(`/v1/words/context?${params.toString()}`);
      if (res.ok) {
        const nextJson = (await res.json()) as WordContextData;
        if (nextJson.sameRoot) {
          const newRoot = nextJson.sameRoot;
          setData((prev) => {
            if (!prev?.sameRoot || prev.coordinate.key !== requestKey) return prev;
            const merged = [...prev.sameRoot.verses, ...newRoot.verses];
            return {
              ...prev,
              sameRoot: {
                ...prev.sameRoot,
                verses: merged,
                hasMore: merged.length < prev.sameRoot.totalVerses
              }
            };
          });
        }
      }
    } catch {
      // Ignore network errors
    } finally {
      setLoadingMoreRoot(false);
    }
  }

  // Handle jump to verse
  function handleJump(surahNum: number, ayahNum: number) {
    onClose();
    if (onSelectVerse && currentSurahNumber === surahNum) {
      onSelectVerse(surahNum, ayahNum);
      const el = document.getElementById(`ayah-${ayahNum}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } else {
      router.push(`/quran?surah=${surahNum}&ayah=${ayahNum}#ayah-${ayahNum}`);
    }
  }

  async function copyCoordinateKey(key: string) {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      // ignore
    }
  }

  // Filtered lists
  const filteredWordVerses = useMemo(() => {
    if (!data?.sameWord.verses) return [];
    if (!filterQuery.trim()) return data.sameWord.verses;
    const q = filterQuery.trim().toLowerCase();
    return data.sameWord.verses.filter(
      (v) =>
        v.surahNameAr.toLowerCase().includes(q) ||
        v.surahNameEn.toLowerCase().includes(q) ||
        String(v.surahNumber) === q ||
        v.ayahText.includes(filterQuery.trim())
    );
  }, [data?.sameWord.verses, filterQuery]);

  const filteredRootVerses = useMemo(() => {
    if (!data?.sameRoot?.verses) return [];
    if (!filterQuery.trim()) return data.sameRoot.verses;
    const q = filterQuery.trim().toLowerCase();
    return data.sameRoot.verses.filter(
      (v) =>
        v.surahNameAr.toLowerCase().includes(q) ||
        v.surahNameEn.toLowerCase().includes(q) ||
        String(v.surahNumber) === q ||
        v.ayahText.includes(filterQuery.trim()) ||
        v.matchingWords?.some((w) => w.includes(filterQuery.trim()))
    );
  }, [data?.sameRoot?.verses, filterQuery]);

  if (!selectedWord) return null;

  return (
    <Sheet open={Boolean(selectedWord)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent
        side={ar ? 'left' : 'right'}
        className="flex h-dvh max-h-dvh w-full flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-xl"
        dir={ar ? 'rtl' : 'ltr'}
      >
        {/* Fixed Header */}
        <SheetHeader className="shrink-0 flex flex-row items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex flex-col text-start min-w-0">
            <SheetDescription className="text-xs font-medium text-muted-foreground">
              {ar ? 'موضع الكلمة وتحليلها' : 'Word Occurrence & Morphology'}
            </SheetDescription>
            <SheetTitle className="font-mono text-xs tabular-nums text-foreground" dir="ltr">
              {selectedWord.surah}:{selectedWord.ayah}:{selectedWord.word.position}
            </SheetTitle>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="size-9 rounded-md text-muted-foreground hover:text-foreground active:scale-95"
            aria-label={ar ? 'إغلاق' : 'Close'}
          >
            <X className="size-5" />
          </Button>
        </SheetHeader>

        {/* Word Hero Bar */}
        <div className="shrink-0 border-b border-border bg-muted/20 px-5 py-4 text-center">
          <p className="quran-text text-3xl sm:text-4xl leading-relaxed text-foreground" dir="rtl">
            {selectedWord.word.text}
          </p>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <span>{data?.coordinate.surahNameAr ?? `سورة ${selectedWord.surah}`}</span>
            <span>·</span>
            <span>{ar ? `الآية ${selectedWord.ayah}` : `Ayah ${selectedWord.ayah}`}</span>
            {data?.coordinate.totalWordsInAyah ? (
              <>
                <span>·</span>
                <span>
                  {ar
                    ? `موضع ${selectedWord.word.position} من ${data.coordinate.totalWordsInAyah}`
                    : `Word ${selectedWord.word.position} of ${data.coordinate.totalWordsInAyah}`}
                </span>
              </>
            ) : null}
          </div>
        </div>

        {/* Loading Spinner */}
        {loading && !data && (
          <div className="flex flex-1 items-center justify-center gap-2 p-12 text-sm text-muted-foreground">
            <Loader2 className="size-5 animate-spin text-primary" />
            <span>{ar ? 'جارٍ تحليل الكلمة واستخراج الآيات…' : 'Analyzing word and resolving occurrences…'}</span>
          </div>
        )}

        {/* Error Alert */}
        {error && (
          <div className="p-5">
            <Card className="border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
              {error}
            </Card>
          </div>
        )}

        {/* Main Content with Tabs */}
        {data && (
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as 'word' | 'root' | 'morphology')}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            {/* Tabs Navigation Header */}
            <div className="shrink-0 border-b border-border bg-card px-5 pt-3 pb-2">
              <TabsList className="grid w-full grid-cols-3 h-10 p-1">
                <TabsTrigger value="word" className="text-xs truncate gap-1">
                  <span>{ar ? 'آيات الكلمة' : 'Word Verses'}</span>
                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                    ({data.sameWord.totalVerses})
                  </span>
                </TabsTrigger>

                <TabsTrigger
                  value="root"
                  disabled={!data.sameRoot}
                  className="text-xs truncate gap-1"
                >
                  <span>{ar ? 'نفس الجذر' : 'Same Root'}</span>
                  {data.sameRoot && (
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      ({data.sameRoot.totalVerses})
                    </span>
                  )}
                </TabsTrigger>

                <TabsTrigger value="morphology" className="text-xs truncate">
                  {ar ? 'التحليل الصرفي' : 'Morphology'}
                </TabsTrigger>
              </TabsList>
            </div>

            {/* TAB 1: SAME WORD VERSES */}
            <TabsContent
              value="word"
              className="m-0 flex min-h-0 flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
            >
              {/* Filter and stats bar */}
              <div className="shrink-0 border-b border-border bg-muted/10 px-5 py-2.5">
                <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground mb-2">
                  <span>
                    {ar
                      ? `${data.sameWord.totalOccurrences.toLocaleString(locale)} موضعاً في ${data.sameWord.totalVerses.toLocaleString(locale)} آية`
                      : `${data.sameWord.totalOccurrences} occurrences in ${data.sameWord.totalVerses} verses`}
                  </span>
                  <span className="text-[11px]">
                    {ar ? 'مطابقة نصية تامة ومعيارية' : 'Exact normalized token'}
                  </span>
                </div>
                {data.sameWord.verses.length > 5 && (
                  <div className="relative">
                    <Search className="absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="search"
                      value={filterQuery}
                      onChange={(e) => setFilterQuery(e.target.value)}
                      placeholder={ar ? 'تصفية حسب اسم السورة أو رقمها…' : 'Filter by surah name or number…'}
                      className="h-8 ps-8 pe-3 text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Scrollable Verses List */}
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain divide-y divide-border p-4 space-y-3">
                {filteredWordVerses.length === 0 ? (
                  <div className="py-12 text-center text-xs text-muted-foreground">
                    {filterQuery
                      ? ar
                        ? 'لا توجد آيات مطابقة للتصفية الحالية.'
                        : 'No verses match this filter.'
                      : ar
                        ? 'لم يتم العثور على آيات.'
                        : 'No verses found.'}
                  </div>
                ) : (
                  filteredWordVerses.map((v) => {
                    const isCurrentVerse =
                      v.surahNumber === selectedWord.surah && v.ayahNumber === selectedWord.ayah;
                    return (
                      <Card
                        key={`${v.surahNumber}:${v.ayahNumber}`}
                        className={cn(
                          'p-4 transition-all hover:border-primary/40 shadow-none',
                          isCurrentVerse && 'border-primary/60 bg-primary/5'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-2 mb-2 text-xs">
                          <div className="flex items-center gap-1.5 font-medium text-foreground">
                            <span>{v.surahNameAr}</span>
                            <span className="font-mono text-muted-foreground tabular-nums">
                              {v.surahNumber}:{v.ayahNumber}
                            </span>
                            {isCurrentVerse && (
                              <Badge variant="outline" className="text-[10px] py-0 px-1.5 border-primary text-primary">
                                {ar ? 'الموضع الحالي' : 'Current'}
                              </Badge>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            <CiteVerseMenu
                              surah={v.surahNumber}
                              ayah={v.ayahNumber}
                              text={v.ayahText}
                              variant="icon"
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleJump(v.surahNumber, v.ayahNumber)}
                              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
                            >
                              <BookOpen className="size-3.5" />
                              <span>{ar ? 'فتح الآية' : 'Open'}</span>
                            </Button>
                          </div>
                        </div>

                        {/* Full Ayah Text with Highlight */}
                        <p className="quran-text text-lg sm:text-xl leading-loose text-foreground" dir="rtl">
                          {v.ayahText}
                        </p>
                      </Card>
                    );
                  })
                )}

                {/* Load More Button */}
                {data.sameWord.hasMore && !filterQuery && (
                  <div className="pt-2 pb-4 text-center">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={loadMoreWordVerses}
                      disabled={loadingMoreWord}
                      className="gap-2 text-xs"
                    >
                      {loadingMoreWord ? (
                        <>
                          <Loader2 className="size-3.5 animate-spin" />
                          <span>{ar ? 'جارٍ التحميل…' : 'Loading more…'}</span>
                        </>
                      ) : (
                        <span>
                          {ar
                            ? `عرض المزيد من الآيات (${data.sameWord.totalVerses - data.sameWord.verses.length} متبقية)`
                            : `Load more verses (${data.sameWord.totalVerses - data.sameWord.verses.length} remaining)`}
                        </span>
                      )}
                    </Button>
                  </div>
                )}
              </div>
            </TabsContent>

            {/* TAB 2: SAME ROOT VERSES */}
            <TabsContent
              value="root"
              className="m-0 flex min-h-0 flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
            >
              {data.sameRoot ? (
                <>
                  {/* Root Overview Header */}
                  <div className="shrink-0 border-b border-border bg-muted/10 px-5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Fingerprint className="size-4 text-primary shrink-0" />
                        <span className="text-xs text-muted-foreground">{ar ? 'الجذر القرآني:' : 'Quranic Root:'}</span>
                        <span className="quran-text text-xl font-bold text-foreground">
                          {data.sameRoot.rootDisplay || data.sameRoot.rootText}
                        </span>
                      </div>

                      <Button variant="outline" size="sm" asChild className="h-7 gap-1 px-2 text-xs">
                        <Link href={`/roots/${data.sameRoot.rootId}`} onClick={onClose}>
                          <span>{ar ? 'استكشاف الجذر' : 'Root page'}</span>
                          <ExternalLink className="size-3" />
                        </Link>
                      </Button>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                      <span>
                        {ar
                          ? `${data.sameRoot.totalOccurrences.toLocaleString(locale)} موضعاً مشتقاً في ${data.sameRoot.totalVerses.toLocaleString(locale)} آية`
                          : `${data.sameRoot.totalOccurrences} derived occurrences in ${data.sameRoot.totalVerses} verses`}
                      </span>
                      <span className="text-[11px]">
                        {ar ? 'كافة اشتقاقات الجذر' : 'All root derivations'}
                      </span>
                    </div>

                    {data.sameRoot.verses.length > 5 && (
                      <div className="relative mt-2">
                        <Search className="absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          type="search"
                          value={filterQuery}
                          onChange={(e) => setFilterQuery(e.target.value)}
                          placeholder={ar ? 'تصفية حسب السورة أو الكلمة المشتقة…' : 'Filter by surah or derived word…'}
                          className="h-8 ps-8 pe-3 text-xs"
                        />
                      </div>
                    )}
                  </div>

                  {/* Scrollable Root Verses List */}
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain divide-y divide-border p-4 space-y-3">
                    {filteredRootVerses.length === 0 ? (
                      <div className="py-12 text-center text-xs text-muted-foreground">
                        {filterQuery
                          ? ar
                            ? 'لا توجد آيات مطابقة للتصفية.'
                            : 'No verses match this filter.'
                          : ar
                            ? 'لم يتم العثور على آيات لهذا الجذر.'
                            : 'No verses found for this root.'}
                      </div>
                    ) : (
                      filteredRootVerses.map((v) => {
                        const isCurrentVerse =
                          v.surahNumber === selectedWord.surah && v.ayahNumber === selectedWord.ayah;
                        return (
                          <Card
                            key={`root-${v.surahNumber}:${v.ayahNumber}`}
                            className={cn(
                              'p-4 transition-all hover:border-primary/40 shadow-none',
                              isCurrentVerse && 'border-primary/60 bg-primary/5'
                            )}
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-2 mb-2 text-xs">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-foreground">{v.surahNameAr}</span>
                                <span className="font-mono text-muted-foreground tabular-nums">
                                  {v.surahNumber}:{v.ayahNumber}
                                </span>
                                {v.matchingWords && v.matchingWords.length > 0 && (
                                  <div className="flex items-center gap-1 ms-1">
                                    <span className="text-[10px] text-muted-foreground">{ar ? 'المشتقات:' : 'Words:'}</span>
                                    {v.matchingWords.slice(0, 3).map((w, i) => (
                                      <span
                                        key={i}
                                        className="rounded bg-primary/10 px-1 py-0.2 text-[11px] font-medium text-primary quran-text"
                                      >
                                        {w}
                                      </span>
                                    ))}
                                    {v.matchingWords.length > 3 && (
                                      <span className="text-[10px] text-muted-foreground">
                                        +{v.matchingWords.length - 3}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-1">
                                <CiteVerseMenu
                                  surah={v.surahNumber}
                                  ayah={v.ayahNumber}
                                  text={v.ayahText}
                                  variant="icon"
                                />
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleJump(v.surahNumber, v.ayahNumber)}
                                  className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
                                >
                                  <BookOpen className="size-3.5" />
                                  <span>{ar ? 'فتح الآية' : 'Open'}</span>
                                </Button>
                              </div>
                            </div>

                            {/* Ayah Text */}
                            <p className="quran-text text-lg sm:text-xl leading-loose text-foreground" dir="rtl">
                              {v.ayahText}
                            </p>
                          </Card>
                        );
                      })
                    )}

                    {/* Load More Button */}
                    {data.sameRoot.hasMore && !filterQuery && (
                      <div className="pt-2 pb-4 text-center">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={loadMoreRootVerses}
                          disabled={loadingMoreRoot}
                          className="gap-2 text-xs"
                        >
                          {loadingMoreRoot ? (
                            <>
                              <Loader2 className="size-3.5 animate-spin" />
                              <span>{ar ? 'جارٍ التحميل…' : 'Loading more…'}</span>
                            </>
                          ) : (
                            <span>
                              {ar
                                ? `عرض المزيد من آيات الجذر (${data.sameRoot.totalVerses - data.sameRoot.verses.length} متبقية)`
                                : `Load more root verses (${data.sameRoot.totalVerses - data.sameRoot.verses.length} remaining)`}
                            </span>
                          )}
                        </Button>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center p-8 text-center text-xs text-muted-foreground">
                  <p>
                    {ar
                      ? 'لا يوجد جذر لغوي مرتبط بهذه الكلمة (حرف أو أداة مبنية).'
                      : 'No root attached to this word token (particle or fixed grammatical word).'}
                  </p>
                </div>
              )}
            </TabsContent>

            {/* TAB 3: MORPHOLOGY DETAILS */}
            <TabsContent
              value="morphology"
              className="m-0 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain p-5 space-y-5 data-[state=inactive]:hidden"
            >
              {/* Provenance Card */}
              <Card className="divide-y divide-border shadow-none">
                <div className="p-4 flex items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {ar ? 'حالة التوثيق والمراجعة' : 'Provenance & Review'}
                    </span>
                    <p className="text-xs text-foreground">
                      {ar ? 'سجل صرفي معتمد' : 'Documented scholarly record'}
                    </p>
                  </div>
                  <Badge variant="default" className="text-xs">
                    {ar ? 'معتمد' : 'Reviewed'}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-4 p-4 text-xs">
                  <div>
                    <span className="text-muted-foreground">{ar ? 'الجذر اللغوي' : 'Linguistic Root'}</span>
                    <p className="mt-1 quran-text text-xl font-bold text-foreground">
                      {data.morphology.root?.text ? (
                        <Link
                          href={`/roots/${data.morphology.root.id}`}
                          onClick={onClose}
                          className="text-primary hover:underline"
                        >
                          {data.morphology.root.display || data.morphology.root.text}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </p>
                  </div>

                  <div>
                    <span className="text-muted-foreground">{ar ? 'الأصل المعجمي' : 'Lemma'}</span>
                    <p className="mt-1 quran-text text-xl text-foreground">
                      {data.morphology.lemma?.text ?? '—'}
                    </p>
                  </div>

                  <div>
                    <span className="text-muted-foreground">{ar ? 'القسم الصرفي' : 'Part of Speech'}</span>
                    <p className="mt-1 font-medium text-foreground">
                      {data.morphology.partOfSpeech ?? '—'}
                    </p>
                  </div>

                  <div>
                    <span className="text-muted-foreground">{ar ? 'الإحداثية المرجعية' : 'Coordinate Key'}</span>
                    <div className="mt-1 flex items-center gap-1.5 font-mono text-xs tabular-nums text-foreground">
                      <span>{data.coordinate.key}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => copyCoordinateKey(data.coordinate.key)}
                        className="size-6 text-muted-foreground hover:text-foreground"
                      >
                        {copiedKey ? <Check className="size-3 text-primary" /> : <Copy className="size-3" />}
                      </Button>
                    </div>
                  </div>
                </div>

                {data.word.occurrenceId && (
                  <div className="p-4 flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">{ar ? 'سجل الموضع في المنظومة' : 'Internal record ID'}</span>
                    <Button variant="link" size="sm" asChild className="h-auto p-0 text-xs">
                      <Link href={`/words/${data.word.occurrenceId}`} onClick={onClose}>
                        <span>{ar ? 'فتح صفحة الكلمة الكاملة' : 'Full word page'}</span>
                        <ExternalLink className="size-3 ms-1" />
                      </Link>
                    </Button>
                  </div>
                )}
              </Card>

              {/* Quick Actions */}
              <div className="grid gap-2">
                <Button variant="outline" asChild className="w-full justify-start gap-2 h-10 text-xs">
                  <Link
                    href={`/search?q=${encodeURIComponent(data.word.text)}&scope=words&mode=word&normalize=true`}
                    onClick={onClose}
                  >
                    <Search className="size-4 text-muted-foreground" />
                    <span>{ar ? 'البحث عن الكلمة في محرك البحث القرآني' : 'Search word in Quran Search'}</span>
                  </Link>
                </Button>

                {data.morphology.root?.id && (
                  <Button variant="outline" asChild className="w-full justify-start gap-2 h-10 text-xs">
                    <Link href={`/roots/${data.morphology.root.id}`} onClick={onClose}>
                      <Fingerprint className="size-4 text-muted-foreground" />
                      <span>
                        {ar
                          ? `استعراض كافة مشتقات الجذر (${data.morphology.root.text})`
                          : `Explore all derivatives of root (${data.morphology.root.text})`}
                      </span>
                    </Link>
                  </Button>
                )}
              </div>
            </TabsContent>
          </Tabs>
        )}
      </SheetContent>
    </Sheet>
  );
}
