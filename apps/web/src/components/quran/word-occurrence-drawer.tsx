'use client';

import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Quote,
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
import { CiteVerseMenu } from '@/components/shared/cite-verse-menu';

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

  const [data, setData] = useState<WordContextData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [copiedKey, setCopiedKey] = useState(false);

  // Fetch initial word context
  useEffect(() => {
    if (!selectedWord) {
      setData(null);
      setError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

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

    fetch(`/v1/words/context?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load word analysis.');
        return (await res.json()) as WordContextData;
      })
      .then((json) => {
        if (!active) return;
        setData(json);
        // Default to word tab, or root if word has 1 occurrence
        if (json.sameWord.totalOccurrences <= 1 && json.sameRoot?.rootText) {
          setActiveTab('root');
        } else {
          setActiveTab('word');
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Network error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedWord]);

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

        {/* Focused word position and morphology only */}
        {data && (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain space-y-5 p-5">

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

          </div>
        )}   </Tabs>
        )}
      </SheetContent>
    </Sheet>
  );
}
