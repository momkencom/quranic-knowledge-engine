import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const CITATION_PATH = new URL('../apps/web/src/lib/citation.ts', import.meta.url);
const SURAHS_URL = new URL('../apps/web/src/lib/qke-surahs.ts', import.meta.url).href;

let cachedModule;
async function loadCitationModule() {
  if (cachedModule) return cachedModule;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-citation-test-'));
  const file = path.join(dir, 'citation.ts');
  try {
    const source = fs
      .readFileSync(CITATION_PATH, 'utf8')
      .replace("from '@/lib/qke-surahs'", `from '${SURAHS_URL}'`);
    fs.writeFileSync(file, source, 'utf8');
    cachedModule = await import(pathToFileURL(file).href);
    return cachedModule;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('formatVerseCitation generates valid BibTeX with escaped specials and verbatim Arabic', async () => {
  const { formatVerseCitation, buildVerseCitationKey, getCitationFilename } = await loadCitationModule();
  const bib = formatVerseCitation(
    {
      surah: 2,
      ayah: 255,
      text: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ\u200f',
      locale: 'en',
      page: 42,
      jozz: 3,
      editionLabel: 'QUL & Tanzil_v1 %100 {test}',
      url: 'https://example.org/en/quran?surah=2&ayah=255',
      accessDate: '2026-12-27'
    },
    'bibtex'
  );

  assert.equal(buildVerseCitationKey({ surah: 2, ayah: 255 }), 'quran_2_255');
  assert.equal(buildVerseCitationKey({ surah: 2, ayah: 255, wordPosition: 4 }), 'quran_2_255_w4');
  assert.equal(getCitationFilename({ surah: 2, ayah: 255 }, 'bibtex'), 'quran-2-255.bib');
  assert.equal(getCitationFilename({ surah: 2, ayah: 255, wordPosition: 4 }, 'markdown'), 'quran-2-255-w4.md');
  assert.equal(getCitationFilename({ surah: 2, ayah: 255 }, 'plain'), 'quran-2-255.txt');

  assert.match(bib, /^@misc\{quran_2_255,/);
  assert.match(bib, /author\s+=\s+\{\{The Holy Quran\}\}/);
  assert.match(bib, /title\s+=\s+\{Surah Al-Baqarah \(2:255\)\}/);
  assert.match(bib, /QUL \\& Tanzil\\_v1 \\%100 \\\{test\\\}/);
  assert.match(bib, /اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ/);
  assert.doesNotMatch(bib, /\u200f/);
  assert.match(bib, /Page 42; Juz 3; Canonical reference 2:255/);
  assert.match(bib, /url\s+=\s+\{https:\/\/example\.org\/en\/quran\?surah=2&ayah=255\}/);
  assert.match(bib, /urldate\s+=\s+\{2026-12-27\}/);
});

test('formatVerseCitation formats Markdown blockquotes in English and Arabic', async () => {
  const { formatVerseCitation } = await loadCitationModule();
  const en = formatVerseCitation(
    {
      surah: 1,
      ayah: 1,
      text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
      locale: 'en',
      page: 1,
      jozz: 1,
      url: 'https://example.org/en/quran?surah=1&ayah=1'
    },
    'markdown'
  );
  assert.match(en, /^> بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\n>\n> — \*\*The Holy Quran\*\*, Surah Al-Fatihah \(1:1\) · p\. 1 · Juz 1 — \[Tanzil Uthmani Edition via QUL\]\(https:\/\/example\.org\/en\/quran\?surah=1&ayah=1\)$/);

  const ar = formatVerseCitation(
    {
      surah: 1,
      ayah: 1,
      text: 'السطر الأول\nالسطر الثاني',
      locale: 'ar',
      wordPosition: 2
    },
    'markdown'
  );
  assert.match(ar, /^> السطر الأول\n> السطر الثاني\n>\n> — \*\*القرآن الكريم\*\*، سورة الفاتحة \(1:1\) · الكلمة 2 — الطبعة العثمانية \(تنزيل عبر QUL\)$/);
});

test('formatVerseCitation formats Plain text in English and Arabic', async () => {
  const { formatVerseCitation } = await loadCitationModule();
  const en = formatVerseCitation(
    {
      surah: 112,
      ayah: 1,
      text: 'قُلْ هُوَ اللَّهُ أَحَدٌ',
      locale: 'en',
      page: 604,
      jozz: 30,
      url: 'https://example.org/en/quran?surah=112&ayah=1'
    },
    'plain'
  );
  assert.equal(
    en,
    '"قُلْ هُوَ اللَّهُ أَحَدٌ" — The Holy Quran, Surah Al-Ikhlas (112:1), Page 604, Juz 30. Tanzil Uthmani Edition via QUL. https://example.org/en/quran?surah=112&ayah=1'
  );

  const ar = formatVerseCitation(
    {
      surah: 112,
      ayah: 1,
      text: 'قُلْ هُوَ اللَّهُ أَحَدٌ',
      locale: 'ar',
      page: 604,
      jozz: 30
    },
    'plain'
  );
  assert.equal(
    ar,
    '«قُلْ هُوَ اللَّهُ أَحَدٌ» — القرآن الكريم، سورة الإخلاص (112:1)، ص 604، الجزء 30. الطبعة العثمانية (تنزيل عبر QUL).'
  );
});

test('CiteVerseMenu is integrated into QuranReader and SearchPanel', () => {
  const reader = fs.readFileSync(new URL('../apps/web/src/components/quran/quran-reader.tsx', import.meta.url), 'utf8');
  const search = fs.readFileSync(new URL('../apps/web/src/components/search/search-panel.tsx', import.meta.url), 'utf8');
  // QuranReader currently exposes inline, icon, and knowledge-context citation actions.
  assert.equal((reader.match(/<CiteVerseMenu/g) ?? []).length, 3);
  assert.equal((search.match(/<CiteVerseMenu/g) ?? []).length, 1);
});
