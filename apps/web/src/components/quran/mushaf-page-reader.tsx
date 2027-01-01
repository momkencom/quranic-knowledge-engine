'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { QvpEngine, CanvasRenderer, wasmUrl } from '@quran.ws/engine';
import { LoaderCircle } from 'lucide-react';

const PAGE_COUNT = 604;
const DATA_BASE = 'https://cdn.quran.ws/qvp/v1.1.0/hafs-kfgqpc-1441';
const ORNAMENTS_URL = `${DATA_BASE}/ornaments.qvo`;
const LONG_PRESS_DELAY = 520;
const LONG_PRESS_MOVE_TOLERANCE = 10;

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
  onWordSelect
}: {
  locale: string;
  initialPage?: number;
  onWordSelect?: (word: WordSelection) => void;
}) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => (ar ? aa : en);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const swipeStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastPanPointRef = useRef<{ x: number; y: number } | null>(null);
  const activePointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchDistanceRef = useRef<number | null>(null);
  const pinchGestureRef = useRef(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const suppressNextClickRef = useRef(false);
  const engineRef = useRef<Engine | null>(null);
  const ornamentsRef = useRef<ReturnType<Engine['loadOrnaments']> | null>(null);
  const pageRef = useRef<Page | null>(null);
  const rendererRef = useRef<CanvasRenderer | null>(null);
  const viewRef = useRef<{ scale: number; offsetX: number; offsetY: number } | null>(null);
  const [pageNumber, setPageNumber] = useState(Math.min(PAGE_COUNT, Math.max(1, initialPage)));
  const [engineReady, setEngineReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const keyboardWordIndexRef = useRef(-1);
  const [keyboardWordText, setKeyboardWordText] = useState('');
  const [accessiblePageText, setAccessiblePageText] = useState('');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const engine = await QvpEngine.init(await fetchBytes(wasmUrl, locale));
        const ornaments = engine.loadOrnaments(await fetchBytes(ORNAMENTS_URL, locale));
        if (cancelled) {
          engine.free();
          return;
        }
        engineRef.current = engine;
        ornamentsRef.current = ornaments;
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
      ornamentsRef.current = null;
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, [ar, locale]);

  useEffect(() => {
    document.body.classList.add('mushaf-reading-active');
    return () => document.body.classList.remove('mushaf-reading-active');
  }, []);

  useEffect(() => {
    if (!engineReady || !engineRef.current || !canvasRef.current) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    setLoading(true);
    setError('');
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
        const ornaments = ornamentsRef.current;
        if (ornaments) {
          nextPage.dress(ornaments, {
            labels: ['surah_name', 'juz', 'page_number'],
            atBinding: true
          });
        }
        setAccessiblePageText(nextPage.words.map((word) => word.textStandard ?? word.text).filter(Boolean).join(' '));
        const canvas = canvasRef.current;
        if (!canvas) return;
        rendererRef.current = new CanvasRenderer(canvas);

        const draw = () => {
          if (!canvas || !pageRef.current || !rendererRef.current) return;
          const rect = canvas.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          // QVP adds leading to the printed line pitch; it never reflows or moves printed words.
          pageRef.current.layout({
            viewportW: rect.width,
            viewportH: rect.height,
            fillHeight: pageNumber >= 3
          });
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
  }, []);

  const handleSwipeStart = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse') return;
    activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    lastPanPointRef.current = { x: event.clientX, y: event.clientY };
    if (activePointersRef.current.size > 1) {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
      longPressStartRef.current = null;
      pinchGestureRef.current = true;
      swipeStartRef.current = null;
      lastPanPointRef.current = null;
      pinchDistanceRef.current = null;
      return;
    }
    swipeStartRef.current = { x: event.clientX, y: event.clientY, time: performance.now() };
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
      if (!engine.zoomIsZoomed({ mode: 'magnify' }, view, layout.fitScale)) return;
      const deltaX = currentPoint.x - lastPoint.x;
      const deltaY = currentPoint.y - lastPoint.y;
      if (deltaX === 0 && deltaY === 0) return;

      swipeStartRef.current = null;
      const rect = canvas.getBoundingClientRect();
      const pannedView = engine.viewPan(view, deltaX, deltaY);
      const nextView = engine.viewClamp(
        pannedView,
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
    const page = pageRef.current;
    const view = viewRef.current;
    if (page && view && page.sidewaysDrag({ mode: 'magnify' }, view, page.currentLayout.fitScale) === 'pan') return;
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    const elapsedSeconds = Math.max((performance.now() - start.time) / 1000, 0.001);
    const velocityX = deltaX / elapsedSeconds;
    const velocityY = deltaY / elapsedSeconds;
    const pageDelta = engineRef.current?.swipePages(deltaX, deltaY, velocityX, velocityY) ?? 0;
    if (pageDelta !== 0) goToPage(pageNumber + pageDelta);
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
    setKeyboardWordText(selection.text);
    onWordSelect?.(selection);
  }, [onWordSelect, pageNumber]);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = null;
    longPressStartRef.current = null;
  }, []);

  const handleLongPressStart = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' || event.button !== 0) return;
    clearLongPress();
    const start = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
    longPressStartRef.current = start;
    longPressTimerRef.current = setTimeout(() => {
      const canvas = canvasRef.current;
      const page = pageRef.current;
      const view = viewRef.current;
      if (!canvas || !page || !view || longPressStartRef.current?.pointerId !== start.pointerId) return;
      const rect = canvas.getBoundingClientRect();
      const point = page.viewToLayout(view, start.x - rect.left, start.y - rect.top);
      const hit = page.hitTestView(point.x, point.y, { maxDistance: 6 });
      if (!hit || hit.word < 0) return;
      suppressNextClickRef.current = true;
      keyboardWordIndexRef.current = hit.word;
      selectWord(hit.word);
    }, LONG_PRESS_DELAY);
  }, [clearLongPress, selectWord]);

  const handleLongPressMove = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    const start = longPressStartRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > LONG_PRESS_MOVE_TOLERANCE) {
      clearLongPress();
    }
  }, [clearLongPress]);

  const handleLongPressEnd = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (longPressStartRef.current?.pointerId === event.pointerId) clearLongPress();
  }, [clearLongPress]);

  const handleCanvasClick = useCallback((event: MouseEvent<HTMLCanvasElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      event.preventDefault();
      return;
    }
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

  return (
    <section dir="rtl" className="mushaf-page-stage" aria-label={t('Full Mushaf page reader', 'قارئ صفحات المصحف الكامل')}>
      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</div>
      ) : (
        <div className="mushaf-page-canvas" onPointerDown={handleSwipeStart} onPointerMove={handlePinchMove} onPointerUp={handleSwipeEnd} onPointerCancel={() => { activePointersRef.current.clear(); pinchDistanceRef.current = null; pinchGestureRef.current = false; lastPanPointRef.current = null; swipeStartRef.current = null; }}>
          <canvas
            ref={canvasRef}
            role="group"
            tabIndex={0}
            onPointerDown={handleLongPressStart}
            onPointerMove={handleLongPressMove}
            onPointerUp={handleLongPressEnd}
            onPointerCancel={clearLongPress}
            onClick={handleCanvasClick}
            onKeyDown={handleCanvasKeyDown}
            aria-describedby="mushaf-keyboard-help"
            aria-label={t(`Mushaf page ${pageNumber}. Use arrow keys to move between words and Enter to inspect.`, `صفحة المصحف ${pageNumber}. استخدم الأسهم للتنقل بين الكلمات وEnter لعرض بياناتها.`)}
            className="block h-auto w-full max-w-full cursor-pointer"
            style={{ aspectRatio: 'auto', width: '100%', height: '100%', maxWidth: '100%', maxHeight: '100%', touchAction: 'none' }}
          />
          {loading && <div className="absolute inset-0 flex items-center justify-center bg-background/75"><LoaderCircle className="size-6 animate-spin text-primary" /><span className="sr-only">{t('Loading page', 'جارٍ تحميل الصفحة')}</span></div>}
        </div>
      )}

      <p id="mushaf-keyboard-help" className="sr-only">{t('Focus the page, use Left and Right arrows to move between words, Home and End to jump, and Enter or Space to inspect the focused word.', 'ضع التركيز على الصفحة، واستخدم السهمين للتنقل بين الكلمات، وHome وEnd للانتقال إلى البداية والنهاية، ثم Enter أو المسافة لعرض الكلمة.')}</p>
      <p aria-live="polite" className="sr-only">{keyboardWordText ? t(`Focused word: ${keyboardWordText}`, `الكلمة المحددة: ${keyboardWordText}`) : ''}</p>
      <p className="sr-only" lang="ar" dir="rtl" aria-label={t('Page text for screen readers', 'نص الصفحة لقارئات الشاشة')}>
        {accessiblePageText}
      </p>

      <p className="sr-only">{t('Tap any word on the page to open its word analysis in the reader.', 'اضغط على أي كلمة في الصفحة لفتح تحليلها في القارئ.')}</p>
      <p className="sr-only">{t('Madinah Mushaf, 1441 AH · King Fahd Complex · Page data by Quran.ws.', 'مصحف المدينة النبوية ١٤٤١هـ · مجمع الملك فهد · بيانات الصفحات من Quran.ws.')}</p>
    </section>
  );
}
