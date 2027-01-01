'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { QvpEngine, CanvasRenderer, wasmUrl } from '@quran.ws/engine';
import { ChevronLeft, ChevronRight, LoaderCircle, Maximize2, Minimize2, ZoomIn, ZoomOut } from 'lucide-react';

const PAGE_COUNT = 604;
const SWIPE_THRESHOLD = 48;
const DATA_BASE = 'https://cdn.quran.ws/qvp/v1.1.0/hafs-kfgqpc-1441';

type Engine = Awaited<ReturnType<typeof QvpEngine.init>>;
type Page = ReturnType<Engine['loadPage']>;
type WordSelection = { surah: number; ayah: number; word: number; text: string; page: number };

async function fetchBytes(url: string, locale: string): Promise<Uint8Array> {
  const response = await fetch(url, { mode: 'cors' });
  if (!response.ok) throw new Error(locale === 'ar' ? `تعذر تحميل ملف المصحف (${response.status})` : `Could not load Mushaf asset (${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

export function MushafPageReader({
  locale,
  initialPage = 1,
  onWordSelect,
  onExit
}: {
  locale: string;
  initialPage?: number;
  onWordSelect?: (word: WordSelection) => void;
  onExit?: () => void;
}) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => (ar ? aa : en);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastPanPointRef = useRef<{ x: number; y: number } | null>(null);
  const activePointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchDistanceRef = useRef<number | null>(null);
  const pinchGestureRef = useRef(false);
  const engineRef = useRef<Engine | null>(null);
  const pageRef = useRef<Page | null>(null);
  const rendererRef = useRef<CanvasRenderer | null>(null);
  const viewRef = useRef<{ scale: number; offsetX: number; offsetY: number } | null>(null);
  const [pageNumber, setPageNumber] = useState(Math.min(PAGE_COUNT, Math.max(1, initialPage)));
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [engineReady, setEngineReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedWord, setSelectedWord] = useState<WordSelection | null>(null);
  const keyboardWordIndexRef = useRef(-1);
  const [keyboardWordText, setKeyboardWordText] = useState('');
  const [accessiblePageText, setAccessiblePageText] = useState('');
  const [pageInput, setPageInput] = useState(String(Math.min(PAGE_COUNT, Math.max(1, initialPage))));

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const engine = await QvpEngine.init(await fetchBytes(wasmUrl, locale));
        if (cancelled) {
          engine.free();
          return;
        }
        engineRef.current = engine;
        setEngineReady(true);
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : (ar ? 'تعذر تشغيل محرك المصحف.' : 'Could not start the Mushaf engine.'));
      }
    })();
    return () => {
      cancelled = true;
      pageRef.current?.free();
      pageRef.current = null;
      engineRef.current?.free();
      engineRef.current = null;
    };
  }, [ar, locale]);

  useEffect(() => {
    setPageInput(String(pageNumber));
  }, [pageNumber]);

  useEffect(() => {
    document.body.classList.add('mushaf-fullscreen');
    const syncFullscreen = () => setIsFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => {
      document.body.classList.remove('mushaf-fullscreen');
      document.removeEventListener('fullscreenchange', syncFullscreen);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const stage = stageRef.current;
    if (!stage) return;
    try {
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch {
      // Fullscreen is unavailable in some embedded browsers; the edge-to-edge reader remains usable.
    }
  }, []);

  useEffect(() => {
    if (!engineReady || !engineRef.current || !canvasRef.current) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    setLoading(true);
    setError('');
    setSelectedWord(null);
    setAccessiblePageText('');

    void (async () => {
      try {
        const nextPage = engineRef.current!.loadPage(
          await fetchBytes(`${DATA_BASE}/${String(pageNumber).padStart(3, '0')}.qvp`, locale)
        );
        if (cancelled) {
          nextPage.free();
          return;
        }
        pageRef.current?.free();
        pageRef.current = nextPage;
        setAccessiblePageText(nextPage.words.map((word) => word.textStandard ?? word.text).filter(Boolean).join(' '));
        const canvas = canvasRef.current;
        if (!canvas) return;
        rendererRef.current = new CanvasRenderer(canvas);

        const draw = () => {
          if (!canvas || !pageRef.current || !rendererRef.current) return;
          const rect = canvas.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          // CanvasRenderer owns DPR sizing and refreshes the fitted layout on resize.
          rendererRef.current.draw(pageRef.current);
          const layout = pageRef.current.currentLayout;
          viewRef.current = { scale: layout.fitScale, offsetX: layout.fitX, offsetY: layout.fitY };
        };

        draw();
        observer = new ResizeObserver(draw);
        observer.observe(canvas);
        setLoading(false);
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : (ar ? 'تعذر تحميل صفحة المصحف.' : 'Could not load this Mushaf page.'));
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [ar, engineReady, locale, pageNumber]);

  const goToPage = useCallback((value: number) => {
    if (!Number.isFinite(value)) return;
    const next = Math.min(PAGE_COUNT, Math.max(1, Math.trunc(value)));
    setPageNumber(next);
    setPageInput(String(next));
  }, []);

  const handleSwipeStart = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse') return;
    activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    lastPanPointRef.current = { x: event.clientX, y: event.clientY };
    if (activePointersRef.current.size > 1) {
      pinchGestureRef.current = true;
      swipeStartRef.current = null;
      lastPanPointRef.current = null;
      pinchDistanceRef.current = null;
      return;
    }
    swipeStartRef.current = { x: event.clientX, y: event.clientY };
  }, []);

  const handlePinchMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!activePointersRef.current.has(event.pointerId)) return;
    const currentPoint = { x: event.clientX, y: event.clientY };
    activePointersRef.current.set(event.pointerId, currentPoint);
    if (activePointersRef.current.size < 2) {
      if (pinchGestureRef.current || activePointersRef.current.size !== 1) return;
      const lastPoint = lastPanPointRef.current;
      lastPanPointRef.current = currentPoint;
      const canvas = canvasRef.current;
      const page = pageRef.current;
      const engine = engineRef.current;
      const renderer = rendererRef.current;
      const view = viewRef.current;
      if (!lastPoint || !canvas || !page || !engine || !renderer || !view) return;

      const layout = page.currentLayout;
      if (view.scale <= layout.fitScale * 1.01) return;
      const deltaX = currentPoint.x - lastPoint.x;
      const deltaY = currentPoint.y - lastPoint.y;
      if (deltaX === 0 && deltaY === 0) return;

      swipeStartRef.current = null;
      const rect = canvas.getBoundingClientRect();
      const nextView = engine.viewClamp(
        { ...view, offsetX: view.offsetX + deltaX, offsetY: view.offsetY + deltaY },
        layout.contentW,
        layout.contentH,
        rect.width,
        rect.height
      );
      viewRef.current = nextView;
      renderer.draw(page, nextView);
      return;
    }

    const [first, second] = Array.from(activePointersRef.current.values());
    const distance = Math.hypot(second.x - first.x, second.y - first.y);
    const previousDistance = pinchDistanceRef.current;
    pinchDistanceRef.current = distance;
    if (!previousDistance || previousDistance <= 0 || distance <= 0) return;

    const canvas = canvasRef.current;
    const page = pageRef.current;
    const engine = engineRef.current;
    const renderer = rendererRef.current;
    const view = viewRef.current;
    if (!canvas || !page || !engine || !renderer || !view) return;

    const rect = canvas.getBoundingClientRect();
    const focalX = (first.x + second.x) / 2 - rect.left;
    const focalY = (first.y + second.y) / 2 - rect.top;
    const nextView = engine.viewZoomAbout(view, focalX, focalY, distance / previousDistance);
    const layout = page.currentLayout;
    const clamped = engine.viewClamp(nextView, layout.contentW, layout.contentH, rect.width, rect.height);
    viewRef.current = clamped;
    renderer.draw(page, clamped);
  }, []);

  const handleSwipeEnd = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse') return;
    activePointersRef.current.delete(event.pointerId);
    if (pinchGestureRef.current) {
      if (activePointersRef.current.size === 0) {
        pinchGestureRef.current = false;
        lastPanPointRef.current = null;
        pinchDistanceRef.current = null;
      }
      return;
    }
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start) return;
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) < SWIPE_THRESHOLD || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return;
    // Mushaf pagination is always RTL: swipe left for the next page, right for the previous page.
    if (deltaX < -SWIPE_THRESHOLD) goToPage(pageNumber + 1);
    else if (deltaX > SWIPE_THRESHOLD) goToPage(pageNumber - 1);
  }, [goToPage, pageNumber]);

  const selectWord = useCallback((wordIndex: number) => {
    const page = pageRef.current;
    const geometry = page?.words[wordIndex];
    if (!page || !geometry || wordIndex < 0) return;
    page.select(wordIndex);
    rendererRef.current?.draw(page, viewRef.current ?? undefined);
    const selection: WordSelection = {
      surah: geometry.surah,
      ayah: geometry.ayah,
      word: geometry.word,
      text: geometry.textStandard ?? page.wordTextStandard(wordIndex),
      page: pageNumber
    };
    setSelectedWord(selection);
    setKeyboardWordText(selection.text);
    onWordSelect?.(selection);
  }, [onWordSelect, pageNumber]);

  const handleCanvasClick = useCallback((event: MouseEvent<HTMLCanvasElement>) => {
    const page = pageRef.current;
    const view = viewRef.current;
    const canvas = canvasRef.current;
    if (!page || !view || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const point = page.viewToLayout(view, event.clientX - rect.left, event.clientY - rect.top);
    const hit = page.hitTestView(point.x, point.y, { maxDistance: 6 });
    if (!hit || hit.word < 0) return;
    keyboardWordIndexRef.current = hit.word;
    selectWord(hit.word);
  }, [selectWord]);

  const handleCanvasKeyDown = useCallback((event: KeyboardEvent<HTMLCanvasElement>) => {
    const page = pageRef.current;
    if (!page || page.words.length === 0) return;

    let nextIndex = keyboardWordIndexRef.current;
    switch (event.key) {
      case 'ArrowLeft':
        nextIndex = nextIndex < 0 ? 0 : Math.min(page.words.length - 1, nextIndex + 1);
        break;
      case 'ArrowRight':
        nextIndex = nextIndex < 0 ? 0 : Math.max(0, nextIndex - 1);
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = page.words.length - 1;
        break;
      case 'Enter':
      case ' ':
        if (nextIndex >= 0) selectWord(nextIndex);
        event.preventDefault();
        return;
      default:
        return;
    }

    event.preventDefault();
    keyboardWordIndexRef.current = nextIndex;
    const word = page.words[nextIndex];
    setKeyboardWordText(word.textStandard ?? page.wordTextStandard(nextIndex));
    page.select(nextIndex);
    rendererRef.current?.draw(page, viewRef.current ?? undefined);
  }, [selectWord]);

  const adjustZoom = useCallback((factor: number) => {
    const page = pageRef.current;
    const renderer = rendererRef.current;
    const view = viewRef.current;
    const canvas = canvasRef.current;
    if (!page || !renderer || !view || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const engine = engineRef.current;
    if (!engine) return;
    const nextView = engine.viewZoomAbout(view, rect.width / 2, rect.height / 2, factor);
    const layout = page.currentLayout;
    const clamped = engine.viewClamp(nextView, layout.contentW, layout.contentH, rect.width, rect.height);
    viewRef.current = clamped;
    renderer.draw(page, clamped);
  }, []);

  return (
    <section ref={stageRef} dir="rtl" className="mushaf-page-stage" aria-label={t('Full Mushaf page reader', 'قارئ صفحات المصحف الكامل')}>
      <div className="mushaf-page-toolbar" role="toolbar" aria-label={t('Mushaf controls', 'أدوات المصحف')}>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => void toggleFullscreen()} className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-muted" aria-label={isFullscreen ? t('Exit fullscreen', 'إنهاء ملء الشاشة') : t('Enter fullscreen', 'ملء الشاشة')}>{isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}</button>
          {onExit && <button type="button" onClick={onExit} className="inline-flex h-10 items-center rounded-full px-3 text-xs font-medium hover:bg-black/5" aria-label={t('Exit Mushaf view', 'الخروج من عرض المصحف')}>{t('Close', 'إغلاق')}</button>}
          <button type="button" onClick={() => goToPage(pageNumber - 1)} disabled={pageNumber <= 1} className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-muted disabled:opacity-40" aria-label={t('Previous page', 'الصفحة السابقة')}>
            <ChevronRight className="size-5 rtl:rotate-0 ltr:rotate-180" />
          </button>
          <button type="button" onClick={() => goToPage(pageNumber + 1)} disabled={pageNumber >= PAGE_COUNT} className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-muted disabled:opacity-40" aria-label={t('Next page', 'الصفحة التالية')}>
            <ChevronLeft className="size-5 rtl:rotate-0 ltr:rotate-180" />
          </button>
          <span className="mx-2 text-xs text-muted-foreground">{t('Page', 'صفحة')} <b className="font-mono tabular-nums text-foreground">{pageNumber}</b> / {PAGE_COUNT}</span>
        </div>
        <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); goToPage(Number(pageInput)); }}>
          <label htmlFor="mushaf-page-number" className="text-xs text-muted-foreground">{t('Go to page', 'انتقل إلى صفحة')}</label>
          <input id="mushaf-page-number" inputMode="numeric" pattern="[0-9]*" min={1} max={PAGE_COUNT} value={pageInput} onChange={(event) => setPageInput(event.target.value)} className="h-10 w-16 rounded-lg border border-border bg-background px-2 text-center font-mono text-sm" />
          <button type="submit" className="h-10 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground">{t('Go', 'اذهب')}</button>
        </form>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => adjustZoom(1.2)} className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-muted" aria-label={t('Zoom in', 'تكبير')}><ZoomIn className="size-4" /></button>
          <button type="button" onClick={() => adjustZoom(1 / 1.2)} className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-muted" aria-label={t('Zoom out', 'تصغير')}><ZoomOut className="size-4" /></button>
        </div>
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</div>
      ) : (
        <div className="mushaf-page-canvas" onPointerDown={handleSwipeStart} onPointerMove={handlePinchMove} onPointerUp={handleSwipeEnd} onPointerCancel={() => { activePointersRef.current.clear(); pinchDistanceRef.current = null; pinchGestureRef.current = false; lastPanPointRef.current = null; swipeStartRef.current = null; }}>
          <canvas
            ref={canvasRef}
            role="group"
            tabIndex={0}
            onClick={handleCanvasClick}
            onKeyDown={handleCanvasKeyDown}
            aria-describedby="mushaf-keyboard-help"
            aria-label={t(`Mushaf page ${pageNumber}. Use arrow keys to move between words and Enter to inspect.`, `صفحة المصحف ${pageNumber}. استخدم الأسهم للتنقل بين الكلمات وEnter لعرض بياناتها.`)}
            className="block h-auto w-full max-w-full cursor-pointer"
            style={{ aspectRatio: '0.707 / 1', maxHeight: '100dvh', width: 'min(100%, calc(100dvh * 0.707))', touchAction: 'none' }}
          />
          {loading && <div className="absolute inset-0 flex items-center justify-center bg-background/75"><LoaderCircle className="size-6 animate-spin text-primary" /><span className="sr-only">{t('Loading page', 'جارٍ تحميل الصفحة')}</span></div>}
        </div>
      )}

      <p id="mushaf-keyboard-help" className="sr-only">{t('Focus the page, use Left and Right arrows to move between words, Home and End to jump, and Enter or Space to inspect the focused word.', 'ضع التركيز على الصفحة، واستخدم السهمين للتنقل بين الكلمات، وHome وEnd للانتقال إلى البداية والنهاية، ثم Enter أو المسافة لعرض الكلمة.')}</p>
      <p aria-live="polite" className="sr-only">{keyboardWordText ? t(`Focused word: ${keyboardWordText}`, `الكلمة المحددة: ${keyboardWordText}`) : ''}</p>
      <p className="sr-only" lang="ar" dir="rtl" aria-label={t('Page text for screen readers', 'نص الصفحة لقارئات الشاشة')}>
        {accessiblePageText}
      </p>

      {selectedWord && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3" aria-live="polite">
          <div className="space-y-1">
            <p className="font-arabic text-xl text-foreground" dir="rtl">{selectedWord.text}</p>
            <p className="text-xs text-muted-foreground" dir="ltr">{selectedWord.surah}:{selectedWord.ayah} · {t('Word', 'الكلمة')} {selectedWord.word}</p>
          </div>
          <span className="text-xs text-muted-foreground">{t('Selected from the verified page geometry', 'تم تحديدها من هندسة الصفحة الموثقة')}</span>
        </div>
      )}
      <p className="sr-only">{t('Tap any word on the page to open its word analysis in the reader.', 'اضغط على أي كلمة في الصفحة لفتح تحليلها في القارئ.')}</p>
      <p className="sr-only">{t('Madinah Mushaf, 1441 AH · King Fahd Complex · Page data by Quran.ws.', 'مصحف المدينة النبوية ١٤٤١هـ · مجمع الملك فهد · بيانات الصفحات من Quran.ws.')}</p>
    </section>
  );
}
