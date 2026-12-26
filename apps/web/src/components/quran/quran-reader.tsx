'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlignJustify,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  BookOpenText,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  GitCompareArrows,
  Layers,
  Link2,
  List,
  LogIn,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Type
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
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
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { EmptyState, PageHeader, StatusAlert } from '@/components/shared';
import { formatNumber } from '@/lib/format';
import type { AyahKnowledgeEntry, SurahKnowledgeContext } from '@/lib/qke-qul-knowledge';
import type { SurahMeta } from '@/lib/qke-surahs';

export type SurahWithCount = SurahMeta & { indexedAyahs: number };

export type ReaderWord = {
  sourceRecordKey: string;
  position: number;
  text: string;
  occurrenceId: string | null;
};

export type MushafDisplayInfo = {
  jozz: number;
  page: number;
  lineStart: number;
  lineEnd: number;
  glyphText: string;
  emlaeyText: string;
  suraNameAr: string;
  suraNameEn: string;
};

export type ReaderVerse = {
  sourceRecordKey: string;
  surah: number;
  ayah: number;
  text: string;
  words: ReaderWord[];
  display?: MushafDisplayInfo;
  displayOnly?: boolean;
};

export type ReaderBookmark = {
  id: string;
  surahNumber: number;
  ayahNumber: number;
  note: string | null;
  createdAt: string;
};

type WordAnalysisItem = {
  analysis_id: string;
  part_of_speech: string | null;
  review_status: string;
  root_id: string | null;
  root_text: string | null;
  lemma_id: string | null;
  lemma_text: string | null;
  dataset_key: string | null;
  dataset_version: string | null;
  license_status: string | null;
  source_title: string | null;
  reviewed_at: string | null;
  review_rationale: string | null;
};

const FONT_SIZE_KEY = 'qke_reader_font_size';
const VIEW_MODE_KEY = 'qke_reader_view_mode';

function bookmarkKey(surah: number, ayah: number) {
  return `${surah}:${ayah}`;
}

export function QuranReader({
  locale,
  surahs,
  totalIndexed,
  initialSurah,
  initialAyah = null,
  initialVerses,
  isAuthenticated = false,
  initialBookmarks = [],
  initialKnowledge = null
}: {
  locale: string;
  surahs: SurahWithCount[];
  totalIndexed: number;
  initialSurah: SurahWithCount;
  initialAyah?: number | null;
  initialVerses: ReaderVerse[];
  isAuthenticated?: boolean;
  initialBookmarks?: ReaderBookmark[];
  initialKnowledge?: SurahKnowledgeContext | null;
}) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => (ar ? aa : en);
  const Arrow = ar ? ArrowLeft : ArrowRight;

  const [surahQuery, setSurahQuery] = useState('');
  const [selectedSurah, setSelectedSurah] = useState<SurahWithCount>(initialSurah);
  const [verses, setVerses] = useState<ReaderVerse[]>(initialVerses);
  const [loadingSurah, setLoadingSurah] = useState(false);
  const [surahError, setSurahError] = useState('');
  const [highlightedAyah, setHighlightedAyah] = useState<number | null>(initialAyah);
  const [copiedAyah, setCopiedAyah] = useState<number | null>(null);
  const [copiedTextAyah, setCopiedTextAyah] = useState<number | null>(null);

  const [fontSize, setFontSize] = useState<number>(28);
  const [viewMode, setViewMode] = useState<'list' | 'continuous' | 'mushaf'>('list');

  const [bookmarks, setBookmarks] = useState<ReaderBookmark[]>(initialBookmarks);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [bookmarkBusyKey, setBookmarkBusyKey] = useState<string | null>(null);
  const [bookmarkError, setBookmarkError] = useState('');

  const [selectedWord, setSelectedWord] = useState<{
    surah: number;
    ayah: number;
    word: ReaderWord;
  } | null>(null);
  const [analyses, setAnalyses] = useState<WordAnalysisItem[]>([]);
  const [loadingAnalyses, setLoadingAnalyses] = useState(false);
  const [analysesError, setAnalysesError] = useState('');

  const [knowledge, setKnowledge] = useState<SurahKnowledgeContext | null>(initialKnowledge);
  const [knowledgeVerse, setKnowledgeVerse] = useState<ReaderVerse | null>(null);
  const [mobileSurahsOpen, setMobileSurahsOpen] = useState(false);

  const bookmarksMap = useMemo(() => {
    const map = new Map<string, ReaderBookmark>();
    for (const b of bookmarks) map.set(bookmarkKey(b.surahNumber, b.ayahNumber), b);
    return map;
  }, [bookmarks]);

  const surahByNumber = useMemo(() => {
    const map = new Map<number, SurahWithCount>();
    for (const s of surahs) map.set(s.number, s);
    return map;
  }, [surahs]);

  // Restore saved reader display preferences
  useEffect(() => {
    try {
      const savedSize = Number(localStorage.getItem(FONT_SIZE_KEY));
      if (Number.isFinite(savedSize) && savedSize >= 20 && savedSize <= 44) {
        setFontSize(savedSize);
      }
      const savedView = localStorage.getItem(VIEW_MODE_KEY);
      if (savedView === 'continuous' || savedView === 'list' || savedView === 'mushaf') {
        setViewMode(savedView);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Scroll to deep-linked ayah when verses are rendered
  useEffect(() => {
    if (!highlightedAyah || loadingSurah || verses.length === 0) return;
    const el = document.getElementById(`ayah-${highlightedAyah}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedAyah, loadingSurah, verses.length]);

  const filteredSurahs = useMemo(() => {
    const q = surahQuery.trim().toLowerCase();
    if (!q) return surahs;
    return surahs.filter(
      (s) =>
        String(s.number).includes(q) ||
        s.nameAr.includes(q) ||
        s.nameEn.toLowerCase().includes(q)
    );
  }, [surahQuery, surahs]);

  function updateReaderUrl(surahNum: number, ayahNum: number | null) {
    const params = new URLSearchParams({ surah: String(surahNum) });
    if (ayahNum) params.set('ayah', String(ayahNum));
    window.history.replaceState(null, '', `/${locale}/quran?${params.toString()}`);
  }

  function handleFontSizeChange(values: number[]) {
    const next = values[0];
    if (!next) return;
    setFontSize(next);
    try {
      localStorage.setItem(FONT_SIZE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  }

  function handleViewModeChange(next: 'list' | 'continuous' | 'mushaf') {
    setViewMode(next);
    try {
      localStorage.setItem(VIEW_MODE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  async function copyVerseText(verse: ReaderVerse) {
    // Never copy raw PUA glyph codes; always copy canonical Uthmani text or clean emlaey fallback.
    const safeText = verse.displayOnly ? (verse.display?.emlaeyText ?? verse.text) : verse.text;
    try {
      await navigator.clipboard.writeText(safeText);
      setCopiedTextAyah(verse.ayah);
      window.setTimeout(() => {
        setCopiedTextAyah((cur) => (cur === verse.ayah ? null : cur));
      }, 1800);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  }

  const hasMushafDisplay = useMemo(
    () => verses.some((v) => Boolean(v.display?.glyphText)),
    [verses]
  );

  const hasDisplayOnlyVerses = useMemo(
    () => verses.length > 0 && verses.every((v) => Boolean(v.displayOnly)),
    [verses]
  );

  const mushafPages = useMemo(() => {
    const groups: Array<{
      page: number;
      jozz: number;
      lineStart: number;
      lineEnd: number;
      verses: ReaderVerse[];
    }> = [];
    const byPage = new Map<number, (typeof groups)[number]>();

    for (const v of verses) {
      if (!v.display) continue;
      let group = byPage.get(v.display.page);
      if (!group) {
        group = {
          page: v.display.page,
          jozz: v.display.jozz,
          lineStart: v.display.lineStart,
          lineEnd: v.display.lineEnd,
          verses: []
        };
        byPage.set(v.display.page, group);
        groups.push(group);
      } else {
        if (v.display.lineStart < group.lineStart) group.lineStart = v.display.lineStart;
        if (v.display.lineEnd > group.lineEnd) group.lineEnd = v.display.lineEnd;
      }
      group.verses.push(v);
    }
    return groups;
  }, [verses]);

  async function selectSurah(meta: SurahWithCount, targetAyah: number | null = null) {
    setSelectedSurah(meta);
    setSelectedWord(null);
    setKnowledgeVerse(null);
    setMobileSurahsOpen(false);
    setHighlightedAyah(targetAyah);
    updateReaderUrl(meta.number, targetAyah);
    setLoadingSurah(true);
    setSurahError('');
    try {
      const res = await fetch(`/v1/quran/surahs/${meta.number}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? t('Could not load surah.', 'تعذر تحميل السورة.'));
      setVerses(data.verses ?? []);
      setKnowledge(data.knowledge ?? null);
    } catch (e) {
      setSurahError(e instanceof Error ? e.message : t('Could not load surah.', 'تعذر تحميل السورة.'));
      setVerses([]);
      setKnowledge(null);
    } finally {
      setLoadingSurah(false);
    }
  }

  async function jumpToVerseCoordinate(verseKey: string) {
    const match = verseKey.trim().match(/^(\d{1,3}):(\d{1,3})$/);
    if (!match) return;
    const surahNum = Number(match[1]);
    const ayahNum = Number(match[2]);
    const meta = surahByNumber.get(surahNum);
    if (!meta) return;
    setKnowledgeVerse(null);
    if (meta.number === selectedSurah.number && verses.length > 0) {
      setHighlightedAyah(ayahNum);
      updateReaderUrl(meta.number, ayahNum);
      document.getElementById(`ayah-${ayahNum}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    await selectSurah(meta, ayahNum);
  }

  async function jumpToBookmark(b: ReaderBookmark) {
    setBookmarksOpen(false);
    const meta = surahByNumber.get(b.surahNumber);
    if (!meta) return;
    if (meta.number === selectedSurah.number && verses.length > 0) {
      setHighlightedAyah(b.ayahNumber);
      updateReaderUrl(meta.number, b.ayahNumber);
      const el = document.getElementById(`ayah-${b.ayahNumber}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    await selectSurah(meta, b.ayahNumber);
  }

  async function copyAyahLink(surahNum: number, ayahNum: number) {
    const url = `${window.location.origin}/${locale}/quran?surah=${surahNum}&ayah=${ayahNum}`;
    updateReaderUrl(surahNum, ayahNum);
    setHighlightedAyah(ayahNum);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedAyah(ayahNum);
      window.setTimeout(() => {
        setCopiedAyah((cur) => (cur === ayahNum ? null : cur));
      }, 1800);
    } catch {
      // Clipboard API may be blocked in restricted contexts; URL bar is already updated
    }
  }

  async function toggleBookmark(surahNum: number, ayahNum: number) {
    if (!isAuthenticated) {
      setBookmarksOpen(true);
      return;
    }
    const key = bookmarkKey(surahNum, ayahNum);
    setBookmarkBusyKey(key);
    setBookmarkError('');
    const existing = bookmarksMap.get(key);
    try {
      if (existing) {
        const res = await fetch(
          `/api/bookmarks?surahNumber=${surahNum}&ayahNumber=${ayahNum}`,
          { method: 'DELETE', cache: 'no-store' }
        );
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error ?? t('Could not remove bookmark.', 'تعذر حذف العلامة المرجعية.'));
        }
        setBookmarks((prev) => prev.filter((item) => bookmarkKey(item.surahNumber, item.ayahNumber) !== key));
      } else {
        const res = await fetch('/api/bookmarks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ surahNumber: surahNum, ayahNumber: ayahNum }),
          cache: 'no-store'
        });
        const data = (await res.json().catch(() => ({}))) as {
          bookmark?: ReaderBookmark;
          error?: string;
        };
        if (!res.ok || !data.bookmark) {
          throw new Error(data.error ?? t('Could not save bookmark.', 'تعذر حفظ العلامة المرجعية.'));
        }
        const saved = data.bookmark;
        setBookmarks((prev) =>
          [...prev.filter((item) => bookmarkKey(item.surahNumber, item.ayahNumber) !== key), saved].sort(
            (a, b) => a.surahNumber - b.surahNumber || a.ayahNumber - b.ayahNumber
          )
        );
      }
    } catch (e) {
      setBookmarkError(e instanceof Error ? e.message : t('Bookmark update failed.', 'تعذر تحديث العلامة المرجعية.'));
    } finally {
      setBookmarkBusyKey(null);
    }
  }

  async function removeBookmarkById(b: ReaderBookmark) {
    const key = bookmarkKey(b.surahNumber, b.ayahNumber);
    setBookmarkBusyKey(key);
    setBookmarkError('');
    try {
      const res = await fetch(`/api/bookmarks?id=${encodeURIComponent(b.id)}`, {
        method: 'DELETE',
        cache: 'no-store'
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? t('Could not remove bookmark.', 'تعذر حذف العلامة المرجعية.'));
      }
      setBookmarks((prev) => prev.filter((item) => item.id !== b.id));
    } catch (e) {
      setBookmarkError(e instanceof Error ? e.message : t('Could not remove bookmark.', 'تعذر حذف العلامة المرجعية.'));
    } finally {
      setBookmarkBusyKey(null);
    }
  }

  async function openWord(surah: number, ayah: number, word: ReaderWord) {
    setSelectedWord({ surah, ayah, word });
    setAnalyses([]);
    setAnalysesError('');
    if (!word.occurrenceId) return;
    setLoadingAnalyses(true);
    try {
      const res = await fetch(`/v1/words/${encodeURIComponent(word.occurrenceId)}/analyses`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? t('Could not load analyses.', 'تعذر تحميل التحليلات.'));
      setAnalyses(data.analyses ?? []);
    } catch (e) {
      setAnalysesError(e instanceof Error ? e.message : t('Could not load analyses.', 'تعذر تحميل التحليلات.'));
    } finally {
      setLoadingAnalyses(false);
    }
  }

  const reviewLabel = (status: string) => {
    if (status === 'reviewed') return t('Reviewed', 'معتمد');
    if (status === 'suggested') return t('Suggested', 'مقترح');
    if (status === 'rejected') return t('Rejected', 'مرفوض');
    return t('Unreviewed', 'غير مراجع');
  };

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <PageHeader
        eyebrow={t('Quran text · Evidence-first reader', 'النص القرآني · قارئ موثق بالمصدر')}
        title={t('The Holy Quran', 'المصحف الشريف')}
        description={t(
          'Select a surah and click any word to inspect its coordinates, recorded analyses, and provenance.',
          'اختر السورة واضغط على أي كلمة لعرض إحداثياتها وتحليلاتها الصرفية ومصدرها الموثق.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs tabular-nums">
              {formatNumber(totalIndexed)} {t('indexed verses', 'آية مفهرسة')}
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setBookmarksOpen(true)}
              className="gap-1.5"
            >
              <Bookmark className="size-3.5" />
              <span>{t('Bookmarks', 'العلامات المرجعية')}</span>
              {bookmarks.length > 0 && (
                <Badge variant="secondary" className="ms-0.5 px-1.5 py-0 font-mono text-[10px] tabular-nums">
                  {bookmarks.length}
                </Badge>
              )}
            </Button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <Card className="hidden max-h-[680px] flex-col gap-0 overflow-hidden p-0 lg:flex">
          <div className="border-b border-border p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                type="search"
                value={surahQuery}
                onChange={(e) => setSurahQuery(e.target.value)}
                placeholder={t('Filter surahs…', 'ابحث عن سورة…')}
                aria-label={t('Filter surahs', 'تصفية السور')}
                className="h-9 ps-8 text-xs"
              />
            </div>
          </div>

          <ScrollArea className="min-h-0 flex-1" dir={ar ? 'rtl' : 'ltr'}>
            <ul className="divide-y divide-border" aria-label={t('Surah list', 'قائمة السور')}>
              {filteredSurahs.map((s) => {
                const active = s.number === selectedSurah.number;
                return (
                  <li key={s.number}>
                    <Button
                      type="button"
                      variant={active ? 'secondary' : 'ghost'}
                      onClick={() => void selectSurah(s)}
                      className={`h-auto w-full justify-between rounded-none px-3.5 py-2.5 text-start text-xs font-normal ${
                        active ? 'bg-accent font-medium text-accent-foreground hover:bg-accent' : ''
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="w-6 shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                          {String(s.number).padStart(3, '0')}
                        </span>
                        <span className="truncate">{ar ? s.nameAr : s.nameEn}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                        {s.indexedAyahs > 0 ? s.indexedAyahs : s.ayahCount}
                      </span>
                    </Button>
                  </li>
                );
              })}
            </ul>
          </ScrollArea>
        </Card>

        <Card className="min-h-[420px] gap-0 p-5 md:p-8">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setMobileSurahsOpen(true)}
                  className="h-9 gap-1.5 whitespace-nowrap shrink-0 lg:hidden"
                  aria-label={t('Select surah', 'اختيار السورة')}
                >
                  <List className="size-3.5" />
                  <span>{ar ? selectedSurah.nameAr : selectedSurah.nameEn}</span>
                  <ChevronDown className="size-3.5 opacity-60" />
                </Button>
                <h2 className="hidden text-xl font-semibold text-foreground lg:block">
                  {ar ? `سورة ${selectedSurah.nameAr}` : `Surah ${selectedSurah.nameEn}`}
                </h2>
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                {selectedSurah.revelation === 'makkah' ? t('Makkan', 'مكية') : t('Madinan', 'مدنية')} ·{' '}
                <span className="font-mono">{selectedSurah.ayahCount}</span> {t('verses', 'آية')}
                {knowledge?.surahDivisions.juz.length ? (
                  <>
                    {' · '}
                    <Link href="/divisions" className="hover:text-primary hover:underline">
                      {t('Juz', 'الجزء')} {knowledge.surahDivisions.juz.join(', ')}
                    </Link>
                  </>
                ) : null}
                {knowledge?.surahDivisions.rukuCount ? (
                  <>
                    {' · '}
                    <span>
                      {formatNumber(knowledge.surahDivisions.rukuCount)} {t('ruku', 'ركوع')}
                    </span>
                  </>
                ) : null}
                {knowledge?.surahDivisions.sajdahAyahs.length ? (
                  <>
                    {' · '}
                    <span className="text-primary">
                      {formatNumber(knowledge.surahDivisions.sajdahAyahs.length)}{' '}
                      {t('sajda', 'سجدة')}
                    </span>
                  </>
                ) : null}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2.5" aria-label={t('Font size', 'حجم الخط')}>
                <Type className="size-3.5 text-muted-foreground" />
                <Slider
                  value={[fontSize]}
                  min={20}
                  max={44}
                  step={2}
                  onValueChange={handleFontSizeChange}
                  className="w-24 sm:w-28"
                  aria-label={t('Quran text font size', 'حجم خط النص القرآني')}
                />
                <span className="w-9 font-mono text-[11px] tabular-nums text-muted-foreground" dir="ltr">
                  {fontSize}px
                </span>
              </div>

              <div className="inline-flex shrink-0 items-center rounded-[var(--radius)] border border-border bg-muted/40 p-0.5">
                <Button
                  type="button"
                  size="sm"
                  variant={viewMode === 'list' ? 'secondary' : 'ghost'}
                  onClick={() => handleViewModeChange('list')}
                  aria-pressed={viewMode === 'list'}
                  className="h-9 shrink-0 gap-1 whitespace-nowrap px-2.5 text-xs sm:h-7"
                >
                  <List className="size-3.5" />
                  <span className="hidden sm:inline">{t('Verses', 'آيات')}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={viewMode === 'continuous' ? 'secondary' : 'ghost'}
                  onClick={() => handleViewModeChange('continuous')}
                  aria-pressed={viewMode === 'continuous'}
                  className="h-9 shrink-0 gap-1 whitespace-nowrap px-2.5 text-xs sm:h-7"
                >
                  <AlignJustify className="size-3.5" />
                  <span className="hidden sm:inline">{t('Continuous', 'متصل')}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={viewMode === 'mushaf' ? 'secondary' : 'ghost'}
                  onClick={() => handleViewModeChange('mushaf')}
                  aria-pressed={viewMode === 'mushaf'}
                  className="h-9 shrink-0 gap-1 whitespace-nowrap px-2.5 text-xs sm:h-7"
                >
                  <BookOpen className="size-3.5" />
                  <span>{t('Mushaf', 'مصحف')}</span>
                </Button>
              </div>
            </div>
          </div>

          {surahError && <StatusAlert tone="error" className="mb-4">{surahError}</StatusAlert>}
          {bookmarkError && <StatusAlert tone="error" className="mb-4">{bookmarkError}</StatusAlert>}
          {hasDisplayOnlyVerses && (
            <StatusAlert tone="info" className="mb-4">
              {t(
                'Showing KFGQPC Hafs Smart display layer while canonical QUL text and word indexing are not yet seeded in this database.',
                'يُعرض النص من طبقة العرض (حفص الذكي - مجمع الملك فهد) ريثما تُحمَّل بيانات النص العثماني المفهرس في قاعدة البيانات.'
              )}
            </StatusAlert>
          )}
          {viewMode === 'mushaf' && verses.length > 0 && !hasMushafDisplay && (
            <StatusAlert tone="info" className="mb-4">
              {t(
                'Mushaf glyph display data is not seeded for this surah yet. Falling back to canonical text.',
                'بيانات عرض المصحف (حفص الذكي) غير متاحة لهذه السورة حالياً. يتم العرض بالنص القياسي.'
              )}
            </StatusAlert>
          )}

          {loadingSurah ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Spinner className="size-4" />
              <span>{t('Loading verses…', 'جارٍ تحميل الآيات…')}</span>
            </div>
          ) : verses.length === 0 ? (
            <EmptyState
              icon={<BookOpenText className="size-5 text-muted-foreground" />}
              title={
                totalIndexed === 0
                  ? t('Quran text seed is not available yet', 'بيانات المصحف الثابتة غير متاحة بعد')
                  : t('This surah is not available in the seeded corpus', 'هذه السورة غير متاحة ضمن بيانات المصحف المثبتة')
              }
              description={t(
                'The repository-managed Uthmani dataset is seeded into the database during deployment.',
                'تُحمّل بيانات المصحف العثماني الثابتة إلى قاعدة البيانات تلقائياً عند النشر.'
              )}
              actions={
                <Button asChild>
                  <Link href="/search">{t('Search index', 'البحث القرآني')}</Link>
                </Button>
              }
            />
          ) : viewMode === 'mushaf' && hasMushafDisplay ? (
            <div className="space-y-8">
              {mushafPages.map((pg, idx) => (
                <section
                  key={`page-${pg.page}`}
                  aria-label={`${t('Page', 'صفحة')} ${pg.page}`}
                  className={idx > 0 ? 'border-t border-border pt-6' : ''}
                >
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2 text-xs text-muted-foreground tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium text-foreground">
                        {t('Page', 'صفحة')} {pg.page}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t('Juz', 'الجزء')} {pg.jozz}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {pg.lineStart === pg.lineEnd
                          ? `${t('Line', 'سطر')} ${pg.lineStart}`
                          : `${t('Lines', 'أسطر')} ${pg.lineStart}–${pg.lineEnd}`}
                      </span>
                    </div>
                    <span className="font-mono text-[11px]" dir="ltr">
                      {pg.verses[0]?.surah}:{pg.verses[0]?.ayah}
                      {pg.verses.length > 1 ? `–${pg.verses[pg.verses.length - 1]?.ayah}` : ''}
                    </span>
                  </div>

                  <div
                    className="mushaf-smart-text text-justify leading-[2.3] text-foreground"
                    dir="rtl"
                    style={{ fontSize: `${fontSize}px` }}
                  >
                    {pg.verses.map((v) => {
                      const key = bookmarkKey(v.surah, v.ayah);
                      const isTarget = highlightedAyah === v.ayah;
                      const isBookmarked = bookmarksMap.has(key);
                      const isTextCopied = copiedTextAyah === v.ayah;
                      return (
                        <span
                          key={v.sourceRecordKey}
                          id={`ayah-${v.ayah}`}
                          className={`group rounded-[var(--radius)] transition-colors ${
                            isTarget ? 'bg-accent/80 ring-1 ring-primary/35' : ''
                          }`}
                        >
                          <span>{v.display?.glyphText ?? v.text}</span>
                          <span className="mx-1.5 inline-flex items-center gap-0.5 align-middle font-sans text-xs tabular-nums text-muted-foreground">
                            <button
                              type="button"
                              onClick={() => void copyAyahLink(v.surah, v.ayah)}
                              title={t('Copy link to ayah', 'نسخ رابط الآية')}
                              className={`cursor-pointer px-0.5 transition-colors hover:text-primary ${
                                isBookmarked ? 'font-semibold text-primary' : ''
                              }`}
                            >
                              ﴿{v.ayah}﴾
                            </button>
                            <button
                              type="button"
                              onClick={() => void copyVerseText(v)}
                              aria-label={t('Copy clean verse text', 'نسخ نص الآية')}
                              title={
                                isTextCopied
                                  ? t('Clean text copied', 'تم نسخ النص')
                                  : t('Copy clean verse text', 'نسخ نص الآية')
                              }
                              className="cursor-pointer opacity-70 transition-opacity hover:text-primary hover:opacity-100"
                            >
                              {isTextCopied ? (
                                <Check className="size-3 text-primary" />
                              ) : (
                                <Copy className="size-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void toggleBookmark(v.surah, v.ayah)}
                              aria-label={
                                isBookmarked
                                  ? t('Remove bookmark', 'إزالة العلامة المرجعية')
                                  : t('Bookmark ayah', 'حفظ علامة مرجعية')
                              }
                              title={
                                isBookmarked
                                  ? t('Remove bookmark', 'إزالة العلامة المرجعية')
                                  : t('Bookmark ayah', 'حفظ علامة مرجعية')
                              }
                              className={`cursor-pointer transition-opacity hover:text-primary ${
                                isBookmarked ? 'text-primary opacity-100' : 'opacity-70 hover:opacity-100'
                              }`}
                            >
                              {isBookmarked ? (
                                <BookmarkCheck className="size-3" />
                              ) : (
                                <Bookmark className="size-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setKnowledgeVerse(v)}
                              aria-label={t('Topics, Mutashabihat & Similar Ayahs', 'الموضوعات والمتشابهات والآيات المماثلة')}
                              title={t('Topics & Cross-references', 'الموضوعات والمتشابهات')}
                              className="cursor-pointer opacity-70 transition-opacity hover:text-primary hover:opacity-100"
                            >
                              <Sparkles className="size-3" />
                            </button>
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </section>
              ))}

              <p className="border-t border-border pt-4 text-[11px] leading-5 text-muted-foreground">
                {t(
                  'Mushaf glyph display powered by the unmodified KFGQPC Hafs Smart v8 font (King Fahd Glorious Quran Printing Complex, ISBN 978-603-8187-46-3). Search, morphology, and clipboard copy strictly use clean canonical/imla’i text.',
                  'يعتمد عرض المصحف على خط حفص الذكي (الإصدار 8) غير المعدّل من مجمع الملك فهد لطباعة المصحف الشريف (ردمك 978-603-8187-46-3). يستخدم البحث والتحليل الصرفي والنسخ النص القياسي النظيف حصراً.'
                )}
              </p>
            </div>
          ) : viewMode === 'continuous' ? (
            <div
              className="quran-text text-justify leading-[2.35] text-foreground"
              dir="rtl"
              style={{ fontSize: `${fontSize}px` }}
            >
              {verses.map((v) => {
                const isTarget = highlightedAyah === v.ayah;
                const isBookmarked = bookmarksMap.has(bookmarkKey(v.surah, v.ayah));
                return (
                  <span
                    key={v.sourceRecordKey}
                    id={`ayah-${v.ayah}`}
                    className={`rounded-[var(--radius)] transition-colors ${
                      isTarget ? 'bg-accent/80 ring-1 ring-primary/35' : ''
                    }`}
                  >
                    {v.words.length > 0
                      ? v.words.map((w) => {
                          const isSelected =
                            selectedWord?.surah === v.surah &&
                            selectedWord?.ayah === v.ayah &&
                            selectedWord?.word.position === w.position;
                          return (
                            <Button
                              key={w.sourceRecordKey}
                              type="button"
                              variant={isSelected ? 'secondary' : 'ghost'}
                              onClick={() => void openWord(v.surah, v.ayah, w)}
                              style={{ fontSize: `${fontSize}px` }}
                              className={`quran-text me-1 inline h-auto px-1 py-0 font-normal leading-[1.95] ${
                                isSelected ? 'bg-accent text-primary ring-1 ring-primary/40 hover:bg-accent' : ''
                              }`}
                            >
                              {w.text}
                            </Button>
                          );
                        })
                      : `${v.text} `}
                    <span className="mx-1.5 inline-flex items-center gap-0.5 align-middle font-sans text-xs tabular-nums">
                      <button
                        type="button"
                        onClick={() => void copyAyahLink(v.surah, v.ayah)}
                        title={t('Copy link to ayah', 'نسخ رابط الآية')}
                        className={`cursor-pointer ${
                          isBookmarked ? 'text-primary font-semibold' : 'text-muted-foreground hover:text-primary'
                        }`}
                      >
                        ﴿{v.ayah}﴾
                      </button>
                      <button
                        type="button"
                        onClick={() => setKnowledgeVerse(v)}
                        aria-label={t('Topics & Cross-references', 'الموضوعات والمتشابهات')}
                        title={t('Topics & Cross-references', 'الموضوعات والمتشابهات')}
                        className="cursor-pointer text-muted-foreground opacity-70 hover:text-primary hover:opacity-100"
                      >
                        <Sparkles className="size-3" />
                      </button>
                    </span>
                  </span>
                );
              })}
            </div>
          ) : (
            <ol className="divide-y divide-border">
              {verses.map((v) => {
                const key = bookmarkKey(v.surah, v.ayah);
                const isBookmarked = bookmarksMap.has(key);
                const isTarget = highlightedAyah === v.ayah;
                const isBusy = bookmarkBusyKey === key;
                const isCopied = copiedAyah === v.ayah;

                return (
                  <li
                    key={v.sourceRecordKey}
                    id={`ayah-${v.ayah}`}
                    className={`py-6 first:pt-2 last:pb-2 transition-colors ${
                      isTarget ? '-mx-3 rounded-[var(--radius)] bg-accent/50 px-3 ring-1 ring-primary/30' : ''
                    }`}
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="font-mono tabular-nums" dir="ltr">
                        {String(v.surah).padStart(2, '0')}:{String(v.ayah).padStart(2, '0')}
                      </span>
                      <div className="flex items-center gap-1">
                        {v.words.length > 0 && (
                          <span className="me-2 hidden sm:inline">
                            {t('Click a word to inspect', 'اضغط على أي كلمة للتحليل')}
                          </span>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-9 text-muted-foreground hover:text-foreground sm:size-7"
                          onClick={() => setKnowledgeVerse(v)}
                          aria-label={t('Topics, Mutashabihat & Similar Ayahs', 'الموضوعات والمتشابهات والآيات المماثلة')}
                          title={t('Topics & Cross-references', 'الموضوعات والمتشابهات')}
                        >
                          <Sparkles className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-9 text-muted-foreground hover:text-foreground sm:size-7"
                          onClick={() => void copyVerseText(v)}
                          aria-label={t('Copy clean verse text', 'نسخ نص الآية')}
                          title={
                            copiedTextAyah === v.ayah
                              ? t('Text copied', 'تم نسخ النص')
                              : t('Copy clean verse text', 'نسخ نص الآية')
                          }
                        >
                          {copiedTextAyah === v.ayah ? (
                            <Check className="size-3.5 text-primary" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-9 text-muted-foreground hover:text-foreground sm:size-7"
                          onClick={() => void copyAyahLink(v.surah, v.ayah)}
                          aria-label={t('Copy link to ayah', 'نسخ رابط الآية')}
                          title={isCopied ? t('Link copied', 'تم النسخ') : t('Copy link to ayah', 'نسخ رابط الآية')}
                        >
                          {isCopied ? <Check className="size-3.5 text-primary" /> : <Link2 className="size-3.5" />}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={isBusy}
                          className={`size-9 sm:size-7 ${isBookmarked ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
                          onClick={() => void toggleBookmark(v.surah, v.ayah)}
                          aria-pressed={isBookmarked}
                          aria-label={
                            isBookmarked
                              ? t('Remove bookmark', 'إزالة العلامة المرجعية')
                              : t('Bookmark ayah', 'حفظ علامة مرجعية')
                          }
                          title={
                            isBookmarked
                              ? t('Remove bookmark', 'إزالة العلامة المرجعية')
                              : t('Bookmark ayah', 'حفظ علامة مرجعية')
                          }
                        >
                          {isBusy ? (
                            <Spinner className="size-3.5" />
                          ) : isBookmarked ? (
                            <BookmarkCheck className="size-3.5" />
                          ) : (
                            <Bookmark className="size-3.5" />
                          )}
                        </Button>
                      </div>
                    </div>

                    {v.words.length > 0 ? (
                      <div
                        className="quran-text flex flex-wrap items-baseline gap-x-2 gap-y-2 leading-[2.3] text-foreground"
                        dir="rtl"
                        style={{ fontSize: `${fontSize}px` }}
                      >
                        {v.words.map((w) => {
                          const isSelected =
                            selectedWord?.surah === v.surah &&
                            selectedWord?.ayah === v.ayah &&
                            selectedWord?.word.position === w.position;
                          return (
                            <Button
                              key={w.sourceRecordKey}
                              type="button"
                              variant={isSelected ? 'secondary' : 'ghost'}
                              onClick={() => void openWord(v.surah, v.ayah, w)}
                              style={{ fontSize: `${fontSize}px` }}
                              className={`quran-text h-auto px-1.5 py-0.5 font-normal leading-[1.9] ${
                                isSelected ? 'bg-accent text-primary ring-1 ring-primary/40 hover:bg-accent' : ''
                              }`}
                            >
                              {w.text}
                            </Button>
                          );
                        })}
                      </div>
                    ) : (
                      <p
                        className="quran-text leading-[2.3] text-foreground"
                        dir="rtl"
                        style={{ fontSize: `${fontSize}px` }}
                      >
                        {v.text}
                      </p>
                    )}

                    {(() => {
                      const entry: AyahKnowledgeEntry | undefined = knowledge?.byAyah[String(v.ayah)];
                      if (!entry && !v.display) return null;
                      const parts: string[] = [];
                      if (v.display) {
                        parts.push(`${t('Page', 'ص')} ${v.display.page}`);
                        parts.push(`${t('Juz', 'ج')} ${v.display.jozz}`);
                      }
                      if (entry?.sajdah) {
                        parts.push(
                          entry.sajdah === 'required'
                            ? t('Sajda (required)', 'سجدة (واجبة)')
                            : t('Sajda (optional)', 'سجدة (مستحبة)')
                        );
                      }
                      if (entry?.topics.length) {
                        parts.push(`${formatNumber(entry.topics.length)} ${t('topics', 'موضوع')}`);
                      }
                      if (entry?.mutashabihat.length) {
                        parts.push(
                          `${formatNumber(entry.mutashabihat.length)} ${t('mutashabihat', 'متشابه')}`
                        );
                      }
                      if (entry?.similar.length) {
                        parts.push(
                          `${formatNumber(entry.similar.length)} ${t('similar', 'آية مماثلة')}`
                        );
                      }
                      if (parts.length === 0) return null;
                      return (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                          <span>{parts.join(' · ')}</span>
                          {entry &&
                            (entry.topics.length > 0 ||
                              entry.mutashabihat.length > 0 ||
                              entry.similar.length > 0 ||
                              entry.sajdah) && (
                              <button
                                type="button"
                                onClick={() => setKnowledgeVerse(v)}
                                className="inline-flex items-center gap-1 text-primary hover:underline"
                              >
                                <Sparkles className="size-3" />
                                <span>{t('Cross-references', 'الشواهد والروابط')}</span>
                              </button>
                            )}
                        </div>
                      );
                    })()}
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      </div>

      {/* Word analysis drawer */}
      <Sheet open={Boolean(selectedWord)} onOpenChange={(open) => { if (!open) setSelectedWord(null); }}>
        <SheetContent
          side={ar ? 'left' : 'right'}
          className="flex w-full max-w-md flex-col gap-0 bg-card p-0 sm:max-w-md"
        >
          {selectedWord && (
            <>
              <SheetHeader className="border-b border-border px-5 py-4">
                <SheetDescription className="text-[11px] font-medium">
                  {t('Word provenance & analysis', 'موضع الكلمة وتحليلها')}
                </SheetDescription>
                <SheetTitle className="font-mono text-xs tabular-nums" dir="ltr">
                  {selectedWord.surah}:{selectedWord.ayah}:{selectedWord.word.position}
                </SheetTitle>
              </SheetHeader>

              <ScrollArea className="flex-1" dir={ar ? 'rtl' : 'ltr'}>
                <div className="space-y-5 p-5">
                  <Card className="bg-muted/40 py-6 text-center shadow-none">
                    <p className="quran-text text-4xl leading-relaxed text-foreground" dir="rtl">
                      {selectedWord.word.text}
                    </p>
                  </Card>

                  <div className="grid gap-2">
                    <Button asChild className="w-full gap-2">
                      <Link
                        href={`/search?q=${encodeURIComponent(selectedWord.word.text)}&scope=words&mode=word&normalize=true`}
                      >
                        <Search className="size-4" />
                        {t('Search all occurrences in Quran', 'البحث عن جميع مواضع الكلمة')}
                      </Link>
                    </Button>
                    <Button variant="outline" asChild className="w-full gap-2">
                      <Link
                        href={`/search?q=${encodeURIComponent(selectedWord.word.text)}&scope=verses&mode=word&normalize=true`}
                      >
                        <BookOpenText className="size-4" />
                        {t('Find verses containing this word', 'عرض الآيات المحتوية على الكلمة')}
                      </Link>
                    </Button>
                  </div>

                  {selectedWord.word.occurrenceId && (
                    <>
                      <Separator />
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">{t('Occurrence record', 'سجل الموضع')}</span>
                        <Button variant="link" size="sm" asChild className="h-auto px-0 text-xs">
                          <Link href={`/words/${selectedWord.word.occurrenceId}`}>
                            {t('Full word page', 'صفحة الكلمة')}
                            <ExternalLink className="size-3.5" />
                          </Link>
                        </Button>
                      </div>
                    </>
                  )}

                  <Separator />

                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold text-foreground">
                      {t('Documented morphology analyses', 'التحليلات الصرفية الموثقة')}
                    </h3>

                    {loadingAnalyses ? (
                      <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
                        <Spinner className="size-3.5" />
                        <span>{t('Loading analyses…', 'جارٍ تحميل التحليلات…')}</span>
                      </div>
                    ) : analysesError ? (
                      <StatusAlert tone="error">{analysesError}</StatusAlert>
                    ) : analyses.length === 0 ? (
                      <Card className="bg-muted/30 p-4 text-xs leading-6 text-muted-foreground shadow-none">
                        {t(
                          'No morphology analyses are attached to this word yet. This system never infers roots or lemmas automatically.',
                          'لا توجد تحليلات صرفية مرتبطة بهذه الكلمة حالياً. لا يستنتج النظام الجذور أو الأصول الصرفية تلقائياً.'
                        )}
                      </Card>
                    ) : (
                      <Card className="divide-y divide-border p-0 shadow-none">
                        {analyses.map((a) => (
                          <div key={a.analysis_id} className="space-y-2 p-4 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <Badge variant={a.review_status === 'reviewed' ? 'default' : 'outline'}>
                                {reviewLabel(a.review_status)}
                              </Badge>
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {a.part_of_speech ?? '—'}
                              </span>
                            </div>
                            <dl className="grid grid-cols-2 gap-2">
                              <div>
                                <dt className="text-muted-foreground">{t('Lemma', 'الأصل')}</dt>
                                <dd className="quran-text text-base text-foreground">{a.lemma_text ?? '—'}</dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground">{t('Root', 'الجذر')}</dt>
                                <dd className="quran-text text-base text-foreground">
                                  {a.root_id && a.root_text ? (
                                    <Link href={`/roots/${a.root_id}`} className="text-primary hover:underline">
                                      {a.root_text}
                                    </Link>
                                  ) : (
                                    a.root_text ?? '—'
                                  )}
                                </dd>
                              </div>
                            </dl>
                            {(a.source_title || a.dataset_key) && (
                              <p className="text-[11px] text-muted-foreground">
                                {t('Source', 'المصدر')}: {a.source_title ?? a.dataset_key}
                                {a.dataset_version ? ` · v${a.dataset_version}` : ''}
                                {a.license_status ? ` · ${a.license_status}` : ''}
                              </p>
                            )}
                            {a.review_rationale && (
                              <p className="text-[11px] leading-5 text-muted-foreground">{a.review_rationale}</p>
                            )}
                          </div>
                        ))}
                      </Card>
                    )}
                  </div>
                </div>
              </ScrollArea>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Reading bookmarks drawer */}
      <Sheet open={bookmarksOpen} onOpenChange={setBookmarksOpen}>
        <SheetContent
          side={ar ? 'left' : 'right'}
          className="flex w-full max-w-md flex-col gap-0 bg-card p-0 sm:max-w-md"
        >
          <SheetHeader className="border-b border-border px-5 py-4">
            <SheetTitle className="flex items-center gap-2 text-base">
              <Bookmark className="size-4 text-primary" />
              {t('Reading bookmarks', 'العلامات المرجعية')}
            </SheetTitle>
            <SheetDescription className="text-xs">
              {t(
                'Personal ayah bookmarks stored in your account database.',
                'علامات الآيات الشخصية المحفوظة في قاعدة بيانات حسابك.'
              )}
            </SheetDescription>
          </SheetHeader>

          <ScrollArea className="flex-1" dir={ar ? 'rtl' : 'ltr'}>
            <div className="p-5">
              {bookmarkError && <StatusAlert tone="error" className="mb-4">{bookmarkError}</StatusAlert>}

              {!isAuthenticated ? (
                <EmptyState
                  icon={<LogIn className="size-5 text-muted-foreground" />}
                  title={t('Sign in to save bookmarks', 'سجّل الدخول لحفظ العلامات المرجعية')}
                  description={t(
                    'Reading bookmarks are linked to your user account so they persist across sessions and devices.',
                    'ترتبط العلامات المرجعية بحسابك الشخصي لتبقى محفوظة عبر الجلسات والأجهزة.'
                  )}
                  actions={
                    <Button asChild>
                      <Link href="/review/morphology/login" prefetch={false}>
                        <LogIn className="size-4" />
                        {t('Sign in', 'تسجيل الدخول')}
                      </Link>
                    </Button>
                  }
                />
              ) : bookmarks.length === 0 ? (
                <EmptyState
                  icon={<Bookmark className="size-5 text-muted-foreground" />}
                  title={t('No bookmarks yet', 'لا توجد علامات مرجعية بعد')}
                  description={t(
                    'Click the bookmark icon beside any verse while reading to save it here.',
                    'اضغط على أيقونة العلامة المرجعية بجانب أي آية أثناء القراءة لحفظها هنا.'
                  )}
                />
              ) : (
                <Card className="divide-y divide-border p-0 shadow-none">
                  {bookmarks.map((b) => {
                    const meta = surahByNumber.get(b.surahNumber);
                    const key = bookmarkKey(b.surahNumber, b.ayahNumber);
                    const isBusy = bookmarkBusyKey === key;
                    return (
                      <div key={b.id} className="flex items-center justify-between gap-2 p-3.5">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => void jumpToBookmark(b)}
                          className="h-auto flex-1 justify-start px-2 py-1.5 text-start font-normal"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm font-medium text-foreground">
                              {meta ? (ar ? `سورة ${meta.nameAr}` : `Surah ${meta.nameEn}`) : `${b.surahNumber}`}
                            </div>
                            <div className="font-mono text-xs tabular-nums text-muted-foreground" dir="ltr">
                              {b.surahNumber}:{b.ayahNumber}
                            </div>
                            {b.note && (
                              <p className="truncate text-xs text-muted-foreground">{b.note}</p>
                            )}
                          </div>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={isBusy}
                          onClick={() => void removeBookmarkById(b)}
                          aria-label={t('Delete bookmark', 'حذف العلامة')}
                          className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                        >
                          {isBusy ? <Spinner className="size-3.5" /> : <Trash2 className="size-3.5" />}
                        </Button>
                      </div>
                    );
                  })}
                </Card>
              )}
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>

      {/* Mobile Surah Picker Sheet (<lg screens) */}
      <Sheet open={mobileSurahsOpen} onOpenChange={setMobileSurahsOpen}>
        <SheetContent
          side={ar ? 'right' : 'left'}
          className="flex w-full max-w-xs flex-col gap-0 bg-card p-0"
        >
          <SheetHeader className="border-b border-border px-4 py-3.5 text-start">
            <SheetTitle className="text-base">{t('Select Surah', 'اختيار السورة')}</SheetTitle>
            <SheetDescription className="text-xs">
              {t('All 114 surahs', 'جميع السور (114)')}
            </SheetDescription>
          </SheetHeader>
          <div className="border-b border-border p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                type="search"
                value={surahQuery}
                onChange={(e) => setSurahQuery(e.target.value)}
                placeholder={t('Filter surahs…', 'ابحث عن سورة…')}
                aria-label={t('Filter surahs', 'تصفية السور')}
                className="h-10 ps-8 text-sm"
              />
            </div>
          </div>
          <ScrollArea className="min-h-0 flex-1" dir={ar ? 'rtl' : 'ltr'}>
            <ul className="divide-y divide-border">
              {filteredSurahs.map((s) => {
                const active = s.number === selectedSurah.number;
                return (
                  <li key={s.number}>
                    <Button
                      type="button"
                      variant={active ? 'secondary' : 'ghost'}
                      onClick={() => void selectSurah(s)}
                      className={`h-11 w-full justify-between rounded-none px-4 text-start text-sm font-normal ${
                        active ? 'bg-accent font-medium text-accent-foreground' : ''
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="w-7 shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                          {String(s.number).padStart(3, '0')}
                        </span>
                        <span className="truncate">{ar ? s.nameAr : s.nameEn}</span>
                      </span>
                      <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                        {s.indexedAyahs > 0 ? s.indexedAyahs : s.ayahCount}
                      </span>
                    </Button>
                  </li>
                );
              })}
            </ul>
          </ScrollArea>
        </SheetContent>
      </Sheet>

      {/* Verse Cross-References & Knowledge Sheet */}
      <Sheet open={Boolean(knowledgeVerse)} onOpenChange={(open) => { if (!open) setKnowledgeVerse(null); }}>
        <SheetContent
          side={ar ? 'left' : 'right'}
          className="flex w-full max-w-lg flex-col gap-0 bg-card p-0 sm:max-w-lg"
        >
          {knowledgeVerse && (() => {
            const entry = knowledge?.byAyah[String(knowledgeVerse.ayah)];
            const metaLine = [
              ar ? `سورة ${selectedSurah.nameAr}` : `Surah ${selectedSurah.nameEn}`,
              knowledgeVerse.display ? `${t('Page', 'ص')} ${knowledgeVerse.display.page}` : null,
              knowledgeVerse.display ? `${t('Juz', 'الجزء')} ${knowledgeVerse.display.jozz}` : null,
              entry?.sajdah
                ? entry.sajdah === 'required'
                  ? t('Sajda (required)', 'سجدة (واجبة)')
                  : t('Sajda (optional)', 'سجدة (مستحبة)')
                : null
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <>
                <SheetHeader className="border-b border-border px-5 py-4 text-start">
                  <SheetDescription className="text-xs text-muted-foreground tabular-nums">
                    {metaLine}
                  </SheetDescription>
                  <SheetTitle className="font-mono text-sm tabular-nums" dir="ltr">
                    {knowledgeVerse.surah}:{knowledgeVerse.ayah}
                  </SheetTitle>
                </SheetHeader>

                <ScrollArea className="flex-1" dir={ar ? 'rtl' : 'ltr'}>
                  <div className="space-y-6 p-5">
                    <Card className="bg-muted/35 p-4 shadow-none">
                      <p className="quran-text text-xl leading-[2.1] text-foreground" dir="rtl">
                        {knowledgeVerse.displayOnly
                          ? (knowledgeVerse.display?.emlaeyText ?? knowledgeVerse.text)
                          : knowledgeVerse.text}
                      </p>
                    </Card>

                    {/* Topics */}
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <h3 className="flex items-center gap-1.5 font-semibold text-foreground">
                          <Tag className="size-3.5 text-primary" />
                          <span>{t('Linked Topics & Ontology', 'الموضوعات والأنطولوجيا المرتبطة')}</span>
                        </h3>
                        <Link href="/topics" className="text-primary hover:underline">
                          {t('Browse index', 'تصفح الفهرس')}
                        </Link>
                      </div>
                      {!entry || entry.topics.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          {t('No QUL topics reference this verse directly.', 'لا توجد موضوعات مرتبطة بهذه الآية مباشرة.')}
                        </p>
                      ) : (
                        <ul className="divide-y divide-border rounded-[var(--radius)] border border-border">
                          {entry.topics.map((topic) => (
                            <li key={topic.id} className="space-y-1 p-3 text-xs">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <span className="font-medium text-foreground">
                                  {ar && topic.nameAr ? topic.nameAr : topic.nameEn}
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                  {[
                                    topic.nameAr && topic.nameEn ? (ar ? topic.nameEn : topic.nameAr) : null,
                                    topic.isThematic ? t('Thematic', 'موضوعي') : null,
                                    topic.isOntology ? t('Ontology', 'أنطولوجي') : null
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              </div>
                              {topic.descriptionClean && (
                                <p className="line-clamp-3 leading-5 text-muted-foreground">
                                  {topic.descriptionClean}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <Separator />

                    {/* Mutashabihat Phrases */}
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <h3 className="flex items-center gap-1.5 font-semibold text-foreground">
                          <GitCompareArrows className="size-3.5 text-primary" />
                          <span>{t('Mutashabihat Phrases', 'العبارات المتشابهة')}</span>
                        </h3>
                        <Link href="/mutashabihat" className="text-primary hover:underline">
                          {t('All phrases', 'كل المتشابهات')}
                        </Link>
                      </div>
                      {!entry || entry.mutashabihat.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          {t('No recurring Mutashabihat phrases recorded on this verse.', 'لا توجد عبارات متشابهة مسجلة لهذه الآية.')}
                        </p>
                      ) : (
                        <ul className="divide-y divide-border rounded-[var(--radius)] border border-border">
                          {entry.mutashabihat.map((m) => (
                            <li key={m.id} className="space-y-2 p-3 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono text-foreground tabular-nums">
                                  #{m.phraseKey} · {t('Source', 'المصدر')} {m.sourceVerseKey} ({m.wordFrom}–{m.wordTo})
                                </span>
                                <span className="text-muted-foreground tabular-nums">
                                  {formatNumber(m.occurrencesCount)} {t('occurrences', 'موضع')}
                                </span>
                              </div>
                              {m.labelAr && (
                                <p className="font-arabic text-sm text-foreground" dir="rtl">
                                  {m.labelAr}
                                </p>
                              )}
                              {m.otherVerses.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {m.otherVerses.map((vk) => (
                                    <Button
                                      key={vk}
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => void jumpToVerseCoordinate(vk)}
                                      className="h-7 px-2 font-mono text-[11px] tabular-nums"
                                    >
                                      {vk}
                                    </Button>
                                  ))}
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <Separator />

                    {/* Similar Ayahs */}
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <h3 className="flex items-center gap-1.5 font-semibold text-foreground">
                          <Layers className="size-3.5 text-primary" />
                          <span>{t('Similar Ayahs', 'الآيات المماثلة')}</span>
                        </h3>
                        <Link href="/mutashabihat" className="text-primary hover:underline">
                          {t('Compare view', 'عرض المقارنة')}
                        </Link>
                      </div>
                      {!entry || entry.similar.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          {t('No matching verse pairs above threshold for this verse.', 'لا توجد آيات مماثلة مسجلة لهذه الآية.')}
                        </p>
                      ) : (
                        <ul className="divide-y divide-border rounded-[var(--radius)] border border-border">
                          {entry.similar.map((sim) => (
                            <li key={sim.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs">
                              <Button
                                type="button"
                                variant="link"
                                onClick={() => void jumpToVerseCoordinate(sim.matchedAyahKey)}
                                className="h-auto p-0 font-mono text-xs tabular-nums"
                              >
                                {sim.matchedAyahKey}
                              </Button>
                              <span className="text-muted-foreground tabular-nums">
                                {formatNumber(sim.matchedWordsCount)} {t('words', 'كلمة')} ·{' '}
                                {formatNumber(sim.coverage)}% {t('cov', 'تغطية')} ·{' '}
                                {formatNumber(sim.score)}% {t('score', 'درجة')}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  </div>
                </ScrollArea>
              </>
            );
          })()}
        </SheetContent>
      </Sheet>
    </div>
  );
}
