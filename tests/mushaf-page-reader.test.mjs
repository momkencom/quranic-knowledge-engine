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
  assert.match(reader, /openWord\(verse\.surah, verse\.ayah, word\)/);
  assert.match(reader, /pendingMushafWord/);
  assert.match(reader, /selectSurah\(meta, selection\.ayah\)/);
});


test('Mushaf mode presents a page-first reading surface without application chrome', () => {
  const reader = read('apps/web/src/components/quran/quran-reader.tsx');
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(reader, /mushaf-reading-mode/);
  assert.match(reader, /viewMode === 'mushaf' \? 'hidden' : 'block'/);
  assert.match(pageReader, /mushaf-page-stage/);
  assert.match(pageReader, /mushaf-page-toolbar/);
  assert.match(pageReader, /mushaf-page-canvas/);
  const styles = read('apps/web/src/app/globals.css');
  assert.match(styles, /\.mushaf-reader-panel/);
  assert.match(styles, /min-height: 100dvh/);
  assert.match(styles, /\.mushaf-page-toolbar/);
});


test('Mushaf reader supports fullscreen, horizontal page swipes and RTL-first navigation', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(pageReader, /requestFullscreen/);
  assert.match(pageReader, /onPointerDown/);
  assert.match(pageReader, /onPointerUp/);
  assert.match(pageReader, /dir="rtl"/);
  assert.match(pageReader, /deltaX < -SWIPE_THRESHOLD/);
  assert.match(pageReader, /deltaX > SWIPE_THRESHOLD/);
  assert.match(pageReader, /Maximize2/);
  const styles = read('apps/web/src/app/globals.css');
  assert.match(styles, /body\.mushaf-fullscreen/);
  assert.match(styles, /\.mushaf-page-stage:fullscreen/);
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

test('Mushaf mobile controls retain accessible touch targets and bounded page navigation', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(pageReader, /disabled=\{pageNumber <= 1\}/);
  assert.match(pageReader, /disabled=\{pageNumber >= PAGE_COUNT\}/);
  assert.match(pageReader, /min=\{1\}/);
  assert.match(pageReader, /max=\{PAGE_COUNT\}/);
  assert.match(pageReader, /onSubmit=\{\(event\) => \{ event\.preventDefault\(\); goToPage\(Number\(pageInput\)\); \}\}/);
  assert.match(pageReader, /aria-label=\{t\('Previous page'/);
  assert.match(pageReader, /aria-label=\{t\('Next page'/);
  assert.match(pageReader, /touchAction: 'none'/);
  const styles = read('apps/web/src/app/globals.css');
  assert.match(styles, /\.mushaf-page-toolbar button\s*\{[^}]*min-height: 2\.5rem/s);
  assert.match(styles, /@media \(max-width: 640px\)/);
  assert.match(styles, /\.mushaf-page-toolbar\s*\{[^}]*flex-wrap: wrap/s);
  assert.match(styles, /mushaf-page-canvas canvas\s*\{[^}]*max-height: calc\(100dvh - 7rem\)/s);
  assert.match(styles, /\.mushaf-page-toolbar > div:first-child\s*\{[^}]*min-width: 0/s);
  assert.match(styles, /\.mushaf-page-toolbar > div:first-child\s*\{[^}]*flex-wrap: wrap/s);
  assert.match(styles, /\.mushaf-page-toolbar > div:first-child > span\s*\{[^}]*white-space: nowrap/s);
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


test('zoomed Mushaf page can be panned with one finger without triggering page navigation', () => {
  const pageReader = read('apps/web/src/components/quran/mushaf-page-reader.tsx');
  assert.match(pageReader, /lastPanPointRef/);
  assert.match(pageReader, /view\.scale <= layout\.fitScale \* 1\.01/);
  assert.match(pageReader, /offsetX: view\.offsetX \+ deltaX/);
  assert.match(pageReader, /offsetY: view\.offsetY \+ deltaY/);
  assert.match(pageReader, /swipeStartRef\.current = null/);
  assert.match(pageReader, /viewClamp\(/);
});
