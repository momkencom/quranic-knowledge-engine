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
  assert.match(reader, /page\.select\(hit\.word\)/);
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

test('Mushaf word selection opens only the selected word position and morphology analysis', () => {
  const drawer = read('apps/web/src/components/quran/word-occurrence-drawer.tsx');
  assert.match(drawer, /setActiveTab\('morphology'\)/);
  assert.match(drawer, /موضع الكلمة وتحليلها/);
  assert.match(drawer, /data\.coordinate\.key/);
  assert.match(drawer, /data\.morphology\.partOfSpeech/);
  assert.doesNotMatch(drawer, /TabsList className=/);
  assert.doesNotMatch(drawer, /آيات الكلمة/);
  assert.doesNotMatch(drawer, /نفس الجذر/);
});
