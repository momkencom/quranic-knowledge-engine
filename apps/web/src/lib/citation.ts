import { getSurahMeta } from '@/lib/qke-surahs';

export type CitationFormat = 'bibtex' | 'markdown' | 'plain';

export interface VerseCitationInput {
  surah: number;
  ayah: number;
  text: string;
  locale?: string;
  url?: string | null;
  wordPosition?: number | null;
  page?: number | null;
  jozz?: number | null;
  editionLabel?: string | null;
  accessDate?: string | null;
}

export const CITATION_MIME_TYPES: Record<CitationFormat, string> = {
  bibtex: 'text/x-bibtex;charset=utf-8',
  markdown: 'text/markdown;charset=utf-8',
  plain: 'text/plain;charset=utf-8'
};

export const CITATION_EXTENSIONS: Record<CitationFormat, string> = {
  bibtex: 'bib',
  markdown: 'md',
  plain: 'txt'
};

function sanitizeQuoteText(raw: string): string {
  return String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u200f/g, '')
    .trim();
}

function escapeBibtexValue(value: string): string {
  return value
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([{}%&$#_])/g, '\\$1')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/\n+/g, ' ');
}

function sanitizeBibtexUrl(url: string): string {
  return url.replace(/[\r\n{}]/g, '').trim();
}

function defaultEditionLabel(ar: boolean): string {
  return ar ? 'الطبعة العثمانية (تنزيل عبر QUL)' : 'Tanzil Uthmani Edition via QUL';
}

export function buildVerseCitationKey(input: Pick<VerseCitationInput, 'surah' | 'ayah' | 'wordPosition'>): string {
  const base = `quran_${input.surah}_${input.ayah}`;
  if (input.wordPosition && input.wordPosition > 0) {
    return `${base}_w${input.wordPosition}`;
  }
  return base;
}

export function getCitationFilename(
  input: Pick<VerseCitationInput, 'surah' | 'ayah' | 'wordPosition'>,
  format: CitationFormat
): string {
  const wordSuffix = input.wordPosition && input.wordPosition > 0 ? `-w${input.wordPosition}` : '';
  return `quran-${input.surah}-${input.ayah}${wordSuffix}.${CITATION_EXTENSIONS[format]}`;
}

export function formatVerseCitation(input: VerseCitationInput, format: CitationFormat): string {
  const ar = input.locale === 'ar';
  const meta = getSurahMeta(input.surah);
  const surahNameAr = meta?.nameAr ?? String(input.surah);
  const surahNameEn = meta?.nameEn ?? String(input.surah);
  const hasWord = Boolean(input.wordPosition && input.wordPosition > 0);
  const refKey = hasWord
    ? `${input.surah}:${input.ayah}:${input.wordPosition}`
    : `${input.surah}:${input.ayah}`;
  const cleanText = sanitizeQuoteText(input.text);
  const edition = (input.editionLabel ?? '').trim() || defaultEditionLabel(ar);
  const url = input.url ? sanitizeBibtexUrl(input.url) : '';

  if (format === 'plain') {
    const locParts: string[] = [];
    if (input.page && input.page > 0) {
      locParts.push(ar ? `ص ${input.page}` : `Page ${input.page}`);
    }
    if (input.jozz && input.jozz > 0) {
      locParts.push(ar ? `الجزء ${input.jozz}` : `Juz ${input.jozz}`);
    }
    if (hasWord) {
      locParts.push(ar ? `الكلمة ${input.wordPosition}` : `word ${input.wordPosition}`);
    }
    const locSuffix = locParts.length > 0 ? (ar ? `، ${locParts.join('، ')}` : `, ${locParts.join(', ')}`) : '';
    const quote = ar ? `«${cleanText}»` : `"${cleanText}"`;
    const sourceLine = ar
      ? `القرآن الكريم، سورة ${surahNameAr} (${input.surah}:${input.ayah})${locSuffix}. ${edition}.`
      : `The Holy Quran, Surah ${surahNameEn} (${input.surah}:${input.ayah})${locSuffix}. ${edition}.`;
    return url
      ? `${quote} — ${sourceLine}${ar ? ` الرابط: ${url}` : ` ${url}`}`
      : `${quote} — ${sourceLine}`;
  }

  if (format === 'markdown') {
    const quotedBody = cleanText
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
    const locParts: string[] = [];
    if (input.page && input.page > 0) {
      locParts.push(ar ? `ص ${input.page}` : `p. ${input.page}`);
    }
    if (input.jozz && input.jozz > 0) {
      locParts.push(ar ? `الجزء ${input.jozz}` : `Juz ${input.jozz}`);
    }
    if (hasWord) {
      locParts.push(ar ? `الكلمة ${input.wordPosition}` : `word ${input.wordPosition}`);
    }
    const locSuffix = locParts.length > 0 ? ` · ${locParts.join(' · ')}` : '';
    const editionRef = url ? `[${edition}](${url})` : edition;
    const attribution = ar
      ? `> — **القرآن الكريم**، سورة ${surahNameAr} (${input.surah}:${input.ayah})${locSuffix} — ${editionRef}`
      : `> — **The Holy Quran**, Surah ${surahNameEn} (${input.surah}:${input.ayah})${locSuffix} — ${editionRef}`;
    return `${quotedBody}\n>\n${attribution}`;
  }

  // BibTeX format (always canonical ASCII/LTR field names, preserving verbatim Arabic Unicode inside text)
  const key = buildVerseCitationKey(input);
  const titleText = hasWord
    ? `Surah ${surahNameEn} (${input.surah}:${input.ayah}, Word ${input.wordPosition})`
    : `Surah ${surahNameEn} (${input.surah}:${input.ayah})`;
  const noteParts: string[] = [];
  if (cleanText) noteParts.push(escapeBibtexValue(cleanText));
  if (input.page && input.page > 0) noteParts.push(`Page ${input.page}`);
  if (input.jozz && input.jozz > 0) noteParts.push(`Juz ${input.jozz}`);
  noteParts.push(`Canonical reference ${refKey}`);

  const bibEdition = escapeBibtexValue(
    (input.editionLabel ?? '').trim() || 'Tanzil Uthmani Edition via QUL'
  );
  const fields = [
    `  author       = {{The Holy Quran}}`,
    `  title        = {${escapeBibtexValue(titleText)}}`,
    `  howpublished = {${bibEdition}}`,
    `  note         = {${noteParts.join('; ')}}`
  ];
  if (url) fields.push(`  url          = {${url}}`);
  if (input.accessDate && /^\d{4}-\d{2}-\d{2}$/.test(input.accessDate)) {
    fields.push(`  urldate      = {${input.accessDate}}`);
  }
  return `@misc{${key},\n${fields.join(',\n')}\n}`;
}
