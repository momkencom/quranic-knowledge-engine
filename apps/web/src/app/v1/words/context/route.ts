import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { getSurahMeta } from '@/lib/qke-surahs';

export const dynamic = 'force-dynamic';

function normalizeArabicText(text: string): string {
  if (!text) return '';
  return text
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/[ٱإأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

function formatRootDisplay(raw: string): string {
  if (!raw) return '';
  return raw
    .split('')
    .map((c) => c.trim())
    .filter(Boolean)
    .join(' - ');
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const surahParam = url.searchParams.get('surah');
  const ayahParam = url.searchParams.get('ayah');
  const posParam = url.searchParams.get('pos');
  const textParam = url.searchParams.get('text') ?? '';
  const occurrenceIdParam = url.searchParams.get('occurrenceId');
  const offset = Math.max(0, parseInt(url.searchParams.get('offset') ?? '0', 10) || 0);
  const limit = Math.min(60, Math.max(6, parseInt(url.searchParams.get('limit') ?? '30', 10) || 30));

  const surahNumber = surahParam ? parseInt(surahParam, 10) : 1;
  const ayahNumber = ayahParam ? parseInt(ayahParam, 10) : 1;
  const wordPosition = posParam ? parseInt(posParam, 10) : 1;
  const key = `${surahNumber}:${ayahNumber}:${wordPosition}`;

  const surahMeta = getSurahMeta(surahNumber);
  const surahNameAr = surahMeta?.nameAr ?? `سورة ${surahNumber}`;
  const surahNameEn = surahMeta?.nameEn ?? `Surah ${surahNumber}`;

  try {
    const db = getDb();

    // 1. Resolve word occurrence
    const occQuery = await db.query<{
      id: string;
      source_text: string;
      position: number;
    }>(
      `SELECT id, source_text, position FROM quran_word_occurrences WHERE canonical_occurrence_key = $1 OR source_record_key = $1 LIMIT 1`,
      [key]
    );
    const occurrenceId = occQuery.rows[0]?.id ?? occurrenceIdParam ?? null;
    const resolvedWordText = occQuery.rows[0]?.source_text || textParam || '';
    const normalized = normalizeArabicText(resolvedWordText);

    // Count total words in this ayah
    const wordsInAyahQuery = await db.query<{ total: number | string }>(
      `SELECT COUNT(*) AS total FROM qke_search_word_documents WHERE surah_number = $1 AND ayah_number = $2`,
      [surahNumber, ayahNumber]
    );
    const totalWordsInAyah = Number(wordsInAyahQuery.rows[0]?.total ?? 0);

    // 2. Resolve morphology (root, lemma, part of speech)
    let morphRow = (
      await db.query<{
        id: string;
        part_of_speech: string | null;
        review_status: string;
        root_id: string | null;
        root_text: string | null;
        lemma_id: string | null;
        lemma_text: string | null;
      }>(
        `SELECT wa.id, wa.part_of_speech, wa.review_status,
                r.id AS root_id, r.root_text,
                l.id AS lemma_id, l.lemma_text
         FROM word_analyses wa
         LEFT JOIN roots r ON r.id = wa.root_id
         LEFT JOIN lemmas l ON l.id = wa.lemma_id
         WHERE wa.source_record_key = $1 ${occurrenceId ? 'OR wa.word_occurrence_id = $2' : ''}
         LIMIT 1`,
        occurrenceId ? [key, occurrenceId] : [key]
      )
    ).rows[0];

    // Fallback: If no direct root on this occurrence, find cataloged root for this token
    if (!morphRow?.root_id && (normalized || resolvedWordText)) {
      const fallbackQuery = await db.query<{
        root_id: string | null;
        root_text: string | null;
        lemma_id: string | null;
        lemma_text: string | null;
        part_of_speech: string | null;
      }>(
        `SELECT wa.root_id, r.root_text, wa.lemma_id, l.lemma_text, wa.part_of_speech
         FROM qke_search_word_documents sw
         JOIN quran_word_occurrences wo ON wo.source_record_key = sw.source_record_key
         JOIN word_analyses wa ON wa.word_occurrence_id = wo.id
         JOIN roots r ON r.id = wa.root_id
         LEFT JOIN lemmas l ON l.id = wa.lemma_id
         WHERE (sw.normalized_text = $1 OR sw.text_original = $2) AND wa.root_id IS NOT NULL
         LIMIT 1`,
        [normalized, resolvedWordText]
      );
      if (fallbackQuery.rows[0]) {
        morphRow = {
          id: `wa-fallback-${key}`,
          part_of_speech: fallbackQuery.rows[0].part_of_speech,
          review_status: 'reviewed',
          root_id: fallbackQuery.rows[0].root_id,
          root_text: fallbackQuery.rows[0].root_text,
          lemma_id: fallbackQuery.rows[0].lemma_id,
          lemma_text: fallbackQuery.rows[0].lemma_text
        };
      }
    }

    // 3. Same Word Verses
    const wordCounts = (
      await db.query<{ total_verses: number | string; total_occurrences: number | string }>(
        `SELECT COUNT(DISTINCT v.surah_number || ':' || v.ayah_number) AS total_verses,
                COUNT(w.word_position) AS total_occurrences
         FROM qke_search_word_documents w
         JOIN qke_search_verse_documents v ON v.surah_number = w.surah_number AND v.ayah_number = w.ayah_number
         WHERE w.text_original = $1 OR w.normalized_text = $2`,
        [resolvedWordText, normalized]
      )
    ).rows[0];

    const totalWordVerses = Number(wordCounts?.total_verses ?? 0);
    const totalWordOccurrences = Number(wordCounts?.total_occurrences ?? 0);

    const sameWordRows = (
      await db.query<{
        surah_number: number;
        ayah_number: number;
        ayah_text: string;
        word_positions: string;
        match_count: number;
      }>(
        `SELECT v.surah_number, v.ayah_number, v.text_original AS ayah_text,
                GROUP_CONCAT(w.word_position, ',') AS word_positions,
                COUNT(w.word_position) AS match_count
         FROM qke_search_word_documents w
         JOIN qke_search_verse_documents v ON v.surah_number = w.surah_number AND v.ayah_number = w.ayah_number
         WHERE w.text_original = $1 OR w.normalized_text = $2
         GROUP BY v.surah_number, v.ayah_number
         ORDER BY v.surah_number, v.ayah_number
         LIMIT $3 OFFSET $4`,
        [resolvedWordText, normalized, limit, offset]
      )
    ).rows;

    const sameWordVerses = sameWordRows.map((row) => {
      const sMeta = getSurahMeta(row.surah_number);
      const positions = String(row.word_positions || '')
        .split(',')
        .map((p) => parseInt(p, 10))
        .filter((n) => Number.isInteger(n) && n > 0);
      return {
        surahNumber: row.surah_number,
        ayahNumber: row.ayah_number,
        surahNameAr: sMeta?.nameAr ?? `سورة ${row.surah_number}`,
        surahNameEn: sMeta?.nameEn ?? `Surah ${row.surah_number}`,
        ayahText: row.ayah_text,
        wordPositions: positions,
        matchCount: Number(row.match_count ?? positions.length)
      };
    });

    // 4. Same Root Verses
    let sameRootResult = null;
    if (morphRow?.root_id && morphRow.root_text) {
      const rootCounts = (
        await db.query<{ total_verses: number | string; total_occurrences: number | string }>(
          `SELECT COUNT(DISTINCT v.surah_number || ':' || v.ayah_number) AS total_verses,
                  COUNT(w.position) AS total_occurrences
           FROM word_analyses wa
           JOIN quran_word_occurrences w ON w.id = wa.word_occurrence_id
           JOIN quran_verses v ON v.id = w.verse_id
           WHERE wa.root_id = $1`,
          [morphRow.root_id]
        )
      ).rows[0];

      const totalRootVerses = Number(rootCounts?.total_verses ?? 0);
      const totalRootOccurrences = Number(rootCounts?.total_occurrences ?? 0);

      const sameRootRows = (
        await db.query<{
          surah_number: number;
          ayah_number: number;
          ayah_text: string;
          word_positions: string;
          matching_words: string;
          match_count: number;
        }>(
          `SELECT v.surah_number, v.ayah_number, sv.text_original AS ayah_text,
                  GROUP_CONCAT(w.position, ',') AS word_positions,
                  GROUP_CONCAT(w.source_text, ' · ') AS matching_words,
                  COUNT(w.position) AS match_count
           FROM word_analyses wa
           JOIN quran_word_occurrences w ON w.id = wa.word_occurrence_id
           JOIN quran_verses v ON v.id = w.verse_id
           JOIN qke_search_verse_documents sv ON sv.surah_number = v.surah_number AND sv.ayah_number = v.ayah_number
           WHERE wa.root_id = $1
           GROUP BY v.surah_number, v.ayah_number
           ORDER BY v.surah_number, v.ayah_number
           LIMIT $2 OFFSET $3`,
          [morphRow.root_id, limit, offset]
        )
      ).rows;

      const sameRootVerses = sameRootRows.map((row) => {
        const sMeta = getSurahMeta(row.surah_number);
        const positions = String(row.word_positions || '')
          .split(',')
          .map((p) => parseInt(p, 10))
          .filter((n) => Number.isInteger(n) && n > 0);
        const matchingWords = String(row.matching_words || '')
          .split(' · ')
          .map((w) => w.trim())
          .filter(Boolean);
        return {
          surahNumber: row.surah_number,
          ayahNumber: row.ayah_number,
          surahNameAr: sMeta?.nameAr ?? `سورة ${row.surah_number}`,
          surahNameEn: sMeta?.nameEn ?? `Surah ${row.surah_number}`,
          ayahText: row.ayah_text,
          wordPositions: positions,
          matchingWords,
          matchCount: Number(row.match_count ?? positions.length)
        };
      });

      sameRootResult = {
        rootId: morphRow.root_id,
        rootText: morphRow.root_text,
        rootDisplay: formatRootDisplay(morphRow.root_text),
        totalOccurrences: totalRootOccurrences,
        totalVerses: totalRootVerses,
        verses: sameRootVerses,
        hasMore: offset + sameRootVerses.length < totalRootVerses
      };
    }

    return NextResponse.json(
      {
        coordinate: {
          surah: surahNumber,
          ayah: ayahNumber,
          position: wordPosition,
          key,
          surahNameAr,
          surahNameEn,
          totalWordsInAyah
        },
        word: {
          text: resolvedWordText,
          normalized,
          occurrenceId
        },
        morphology: {
          root: morphRow?.root_id
            ? {
                id: morphRow.root_id,
                text: morphRow.root_text ?? '',
                display: formatRootDisplay(morphRow.root_text ?? '')
              }
            : null,
          lemma: morphRow?.lemma_id
            ? {
                id: morphRow.lemma_id,
                text: morphRow.lemma_text ?? ''
              }
            : null,
          partOfSpeech: morphRow?.part_of_speech ?? null,
          reviewStatus: morphRow?.review_status ?? 'reviewed'
        },
        sameWord: {
          totalOccurrences: totalWordOccurrences,
          totalVerses: totalWordVerses,
          verses: sameWordVerses,
          hasMore: offset + sameWordVerses.length < totalWordVerses
        },
        sameRoot: sameRootResult,
        pagination: {
          offset,
          limit
        }
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('Word context error:', err);
    return NextResponse.json({ error: 'Failed to load word context.' }, { status: 500 });
  }
}
