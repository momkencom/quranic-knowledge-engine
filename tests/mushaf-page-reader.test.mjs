import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), 'utf8');

test('web app pins the official Quran page engine in its manifest and lockfile', () => {
  const manifest = JSON.parse(read('apps/web/package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(manifest.dependencies['@quran.ws/engine'], '1.0.0');
  assert.equal(lock.packages['apps/web'].dependencies['@quran.ws/engine'], '1.0.0');
  assert.equal(lock.packages['node_modules/@quran.ws/engine'].version, '1.0.0');
});

test('full-page Mushaf reader loads versioned QVP pages and supports word hit testing', () => {
  const reader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(reader, /QvpEngine, CanvasRenderer, wasmUrl/);
  assert.match(reader, /qvp\/v1\.1\.0\/hafs-kfgqpc-1441/);
  assert.match(reader, /PAGE_COUNT = 604/);
  assert.match(reader, /hitTestView\(/);
  assert.match(reader, /selectWord\(hit\.word\)/);
  assert.match(reader, /page\.select\(wordIndex\)/);
  assert.match(reader, /wordTextStandard/);
  assert.match(reader, /ResizeObserver/);
  assert.match(reader, /accessiblePageText/);
  const types = read('apps/web/src/types/quran-engine.d.ts');
  assert.match(types, /declare module '@quran\.ws\/engine'/);
});

test('Quran reader exposes Mushaf mode and routes selected words to the existing analysis drawer', () => {
  const reader = read('apps/web/src/components/quran/quran-reader.tsx');
  assert.match(reader, /viewMode === 'mushaf'/);
  assert.match(reader, /handleViewModeChange\('mushaf'\)/);
  assert.match(reader, /onWordSelect=\{/);
  assert.match(reader, /openWord\(\s*selection\.surah,\s*selection\.ayah,/);
  assert.match(reader, /pendingMushafWord/);
  assert.match(reader, /selectSurah\(meta, selection\.ayah\)/);
});


test('Mushaf mode presents an engine-only page surface without custom controls', () => {
  const reader = read('apps/web/src/components/quran/quran-reader.tsx');
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(reader, /mushaf-reading-mode/);
  assert.ok(reader.includes("viewMode === 'mushaf' ? 'hidden' : 'block'"));
  assert.match(pageReader, /mushaf-page-stage/);
  assert.match(pageReader, /mushaf-page-canvas/);
  assert.doesNotMatch(pageReader, /mushaf-page-toolbar|<button|<form|<input/);
  assert.doesNotMatch(pageReader, /requestFullscreen|onExit/);
  const styles = read('apps/web/src/app/globals.css');
  assert.ok(styles.includes('.mushaf-reader-panel'));
  assert.match(styles, /min-height: 100dvh/);
  assert.doesNotMatch(styles, /mushaf-page-toolbar/);
});


test('Mushaf gestures delegate pan, zoom and RTL page swipes to Quran.ws Engine', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.ok(pageReader.includes('engine.viewPan(view, deltaX, deltaY)'));
  assert.ok(pageReader.includes('engine.viewZoomAbout('));
  assert.ok(pageReader.includes('swipePages(deltaX, deltaY, velocityX, velocityY)'));
  assert.ok(pageReader.includes('engine.viewClamp('));
  assert.match(pageReader, /onPointerDown/);
  assert.match(pageReader, /onPointerMove/);
  assert.match(pageReader, /onPointerUp/);
  assert.doesNotMatch(pageReader, /SWIPE_THRESHOLD|requestFullscreen|toggleFullscreen|adjustZoom/);
  const styles = read('apps/web/src/app/globals.css');
  assert.ok(styles.includes('body.mushaf-reading-active'));
});


test('word tap restores complete occurrence exploration, root derivatives, morphology and navigation', () => {
  const drawer = read('apps/web/src/components/quran/word-occurrence-drawer.tsx');
  assert.match(drawer, /TabsList/);
  assert.match(drawer, /آيات الكلمة/);
  assert.match(drawer, /نفس الجذر/);
  assert.match(drawer, /التحليل الصرفي/);
  assert.match(drawer, /filteredWordVerses/);
  assert.match(drawer, /filteredRootVerses/);
  assert.match(drawer, /loadMoreWordVerses/);
  assert.match(drawer, /loadMoreRootVerses/);
  assert.match(drawer, /handleJump\(/);
  assert.match(drawer, /Search word in Quran Search|البحث عن الكلمة في محرك البحث القرآني/);
  assert.match(drawer, /استعراض كافة مشتقات الجذر/);
});

test('Mushaf page is edge-to-edge with no app-owned navigation or zoom controls', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.doesNotMatch(pageReader, /pageInput|mushaf-page-number|Previous page|Next page|Zoom in|Zoom out/);
  assert.doesNotMatch(pageReader, /<button|<form|<input|selectedWord/);
  assert.match(pageReader, /touchAction: 'none'/);
  const styles = read('apps/web/src/app/globals.css');
  assert.doesNotMatch(styles, /mushaf-page-toolbar/);
  assert.doesNotMatch(styles, /padding-bottom: 7rem/);
  assert.match(styles, /mushaf-page-canvas canvas/);
});


test('full Mushaf pages are rendered exclusively by Quran.ws Engine', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(pageReader, /from '@quran\.ws\/engine'/);
  assert.match(pageReader, /QvpEngine\.init/);
  assert.match(pageReader, /\.loadPage\(/);
  assert.match(pageReader, /new CanvasRenderer\(/);
  assert.match(pageReader, /\.qvp/);
  assert.doesNotMatch(pageReader, /<img[^>]+(?:mushaf|page)/i);
  assert.doesNotMatch(pageReader, /dangerouslySetInnerHTML/);
});

test('Mushaf canvas supports keyboard navigation and activation of Quranic words', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(pageReader, /tabIndex=\{0\}/);
  assert.match(pageReader, /role="group"/);
  assert.match(pageReader, /onKeyDown=\{handleCanvasKeyDown\}/);
  assert.match(pageReader, /ArrowLeft/);
  assert.match(pageReader, /ArrowRight/);
  assert.match(pageReader, /Home/);
  assert.match(pageReader, /End/);
  assert.match(pageReader, /Enter/);
  assert.match(pageReader, /page\.select\(/);
  assert.match(pageReader, /aria-live="polite"/);
  const styles = read('apps/web/src/app/globals.css');
  assert.match(styles, /\.mushaf-page-canvas canvas:focus-visible\s*\{[^}]*outline/s);
  assert.match(styles, /\.mushaf-page-canvas canvas:focus-visible\s*\{[^}]*outline-offset/s);
});


test('Mushaf page supports two-finger pinch zoom through Quran Engine view transforms', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(pageReader, /activePointersRef/);
  assert.match(pageReader, /handlePinchMove/);
  assert.match(pageReader, /viewZoomAbout\(view, focalX, focalY/);
  assert.match(pageReader, /viewClamp\(/);
  assert.match(pageReader, /onPointerMove=\{handlePinchMove\}/);
  assert.match(pageReader, /touchAction: 'none'/);
});


test('zoomed Mushaf page can be panned with one finger using Quran Engine view transforms', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.ok(pageReader.includes('lastPanPointRef'));
  assert.ok(pageReader.includes("engine.zoomIsZoomed({ mode: 'magnify' }, view, layout.fitScale)"));
  assert.ok(pageReader.includes("page.sidewaysDrag({ mode: 'magnify' }, view, page.currentLayout.fitScale)"));
  assert.ok(pageReader.includes('engine.viewPan(view, deltaX, deltaY)'));
  assert.ok(pageReader.includes('swipeStartRef.current = null'));
  assert.ok(pageReader.includes('viewClamp('));
});


test('QVP page furniture uses native labels at the binding with parity-aware outer placement', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(pageReader, /loadOrnaments/);
  assert.match(pageReader, /labels:\s*\['surah_name',\s*'juz',\s*'page_number'\]/);
  assert.match(pageReader, /atBinding:\s*true/);
  assert.match(pageReader, /\.dress\(/);
  const types = read('apps/web/src/types/quran-engine.d.ts');
  assert.match(types, /loadOrnaments/);
  assert.match(types, /fillHeight\?: boolean/);
});

test('QVP pages 3–604 fill available height without reflowing printed word positions', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(pageReader, /pageNumber\s*>=\s*3/);
  assert.match(pageReader, /fillHeight:\s*pageNumber >= 3/);
  assert.match(pageReader, /pageRef\.current\.layout\(/);
  assert.doesNotMatch(pageReader, /reflow\s*:/);
});

test('touching and holding a QVP word opens its analysis sheet directly', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(pageReader, /LONG_PRESS_DELAY/);
  assert.match(pageReader, /handleLongPressStart/);
  assert.match(pageReader, /handleLongPressMove/);
  assert.match(pageReader, /handleLongPressEnd/);
  assert.match(pageReader, /suppressNextClickRef/);
  assert.match(pageReader, /onPointerDown=\{handleLongPressStart\}/);
  assert.match(pageReader, /onPointerUp=\{handleLongPressEnd\}/);
  assert.match(pageReader, /hitTestView\(/);
  assert.match(pageReader, /selectWord\(hit\.word\)/);
});


test('QVP canvas receives the complete reader viewport so native fill-height can use all available height', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(pageReader, /aspectRatio:\s*'auto'/);
  assert.match(pageReader, /width:\s*'100%'/);
  assert.match(pageReader, /height:\s*'100%'/);
  assert.match(pageReader, /maxHeight:\s*'100%'/);
});


test('QVP word selection opens analysis even when the verse is display-only without indexed words', () => {
  const reader = read('apps/web/src/components/quran/quran-reader.tsx');
  assert.match(reader, /QVP remains the source of truth when the local verse is display-only/);
  assert.match(reader, /word \?\? \{/);
  assert.match(reader, /position: selection\.word/);
  assert.match(reader, /text: selection\.text/);
  assert.match(reader, /openWord\(/);
});


test('display-only fallback notice does not consume full-page Mushaf viewport height', () => {
  const reader = read('apps/web/src/components/quran/quran-reader.tsx');
  assert.match(reader, /hasDisplayOnlyVerses && viewMode !== 'mushaf'/);
});


test('starting a multi-touch pinch cancels any pending long-press word activation', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(pageReader, /activePointersRef\.current\.size > 1\) \{[\s\S]*?clearTimeout\(longPressTimerRef\.current\)/);
  assert.match(pageReader, /longPressStartRef\.current = null;[\s\S]*?pinchGestureRef\.current = true/);
});
