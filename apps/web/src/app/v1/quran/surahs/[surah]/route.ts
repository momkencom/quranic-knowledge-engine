import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { qulSurahMetadataSql, qulSurahVersesSql, qulSurahWordsSql } from '@/lib/qke-qul';
import { getSurahMeta } from '@/lib/qke-surahs';

export const dynamic = 'force-dynamic';

type DisplayRow = {
  surah_number: number | string;
  ayah_number: number | string;
  jozz: number | string;
  page: number | string;
  line_start: number | string;
  line_end: number | string;
  sura_name_ar: string;
  sura_name_en: string;
  aya_text: string;
  aya_text_emlaey: string;
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ surah: string }> }
) {
  const { surah: raw } = await context.params;
  const surahNumber = Number(raw);
  if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
    return NextResponse.json({ error: 'Surah number must be an integer between 1 and 114.' }, { status: 400 });
  }

  try {
    const db = getDb();

    const displayPromise = db
      .query<DisplayRow>(
        `SELECT surah_number, ayah_number, jozz, page, line_start, line_end,
                sura_name_ar, sura_name_en, aya_text, aya_text_emlaey
         FROM qke_mushaf_display_verses
         WHERE surah_number = $1
         ORDER BY ayah_number`,
        [surahNumber]
      )
      .catch(() => ({ rows: [] as DisplayRow[], rowCount: 0 }));

    const [metaRes, versesRes, wordsRes, displayRes] = await Promise.all([
      db
        .query<{
          number: number | string;
          name_ar: string;
          name_en: string;
          revelation: string;
          ayah_count: number | string;
        }>(qulSurahMetadataSql(surahNumber).text, [String(surahNumber)])
        .catch(() => ({ rows: [], rowCount: 0 })),
      db
        .query<{
          source_record_key: string;
          surah_number: number | string;
          ayah_number: number | string;
          text_original: string;
        }>(qulSurahVersesSql(surahNumber).text, [surahNumber])
        .catch(() => ({ rows: [], rowCount: 0 })),
      db
        .query<{
          source_record_key: string;
          ayah_number: number | string;
          word_position: number | string;
          text_original: string;
          word_occurrence_id: string | null;
        }>(qulSurahWordsSql(surahNumber).text, [surahNumber])
        .catch(() => ({ rows: [], rowCount: 0 })),
      displayPromise
    ]);

    const fallbackMeta = getSurahMeta(surahNumber);
    const metaRow = metaRes.rows[0];
    if (!metaRow && !fallbackMeta) {
      return NextResponse.json({ error: 'Surah metadata was not found.' }, { status: 404 });
    }

    const meta = metaRow
      ? {
          number: Number(metaRow.number),
          nameAr: metaRow.name_ar,
          nameEn: metaRow.name_en,
          revelation: metaRow.revelation === 'makkah' ? 'makkah' : 'madinah',
          ayahCount: Number(metaRow.ayah_count)
        }
      : {
          number: fallbackMeta!.number,
          nameAr: fallbackMeta!.nameAr,
          nameEn: fallbackMeta!.nameEn,
          revelation: fallbackMeta!.revelation,
          ayahCount: fallbackMeta!.ayahCount
        };

    const displayByAyah = new Map<
      number,
      {
        jozz: number;
        page: number;
        lineStart: number;
        lineEnd: number;
        glyphText: string;
        emlaeyText: string;
        suraNameAr: string;
        suraNameEn: string;
      }
    >();
    for (const d of displayRes.rows) {
      displayByAyah.set(Number(d.ayah_number), {
        jozz: Number(d.jozz),
        page: Number(d.page),
        lineStart: Number(d.line_start),
        lineEnd: Number(d.line_end),
        glyphText: d.aya_text,
        emlaeyText: d.aya_text_emlaey,
        suraNameAr: d.sura_name_ar,
        suraNameEn: d.sura_name_en
      });
    }

    const wordsByAyah = new Map<
      number,
      Array<{
        sourceRecordKey: string;
        position: number;
        text: string;
        occurrenceId: string | null;
      }>
    >();
    for (const row of wordsRes.rows) {
      const ayah = Number(row.ayah_number);
      const list = wordsByAyah.get(ayah) ?? [];
      list.push({
        sourceRecordKey: row.source_record_key,
        position: Number(row.word_position),
        text: row.text_original,
        occurrenceId: row.word_occurrence_id
      });
      wordsByAyah.set(ayah, list);
    }

    const verses =
      versesRes.rows.length > 0
        ? versesRes.rows.map((v) => {
            const ayah = Number(v.ayah_number);
            return {
              sourceRecordKey: v.source_record_key,
              surah: Number(v.surah_number),
              ayah,
              text: v.text_original,
              words: wordsByAyah.get(ayah) ?? [],
              display: displayByAyah.get(ayah)
            };
          })
        : displayRes.rows.map((d) => {
            const ayah = Number(d.ayah_number);
            return {
              sourceRecordKey: `hafs-smart:${surahNumber}:${ayah}`,
              surah: Number(d.surah_number),
              ayah,
              text: d.aya_text_emlaey,
              words: [],
              displayOnly: true,
              display: displayByAyah.get(ayah)
            };
          });

    return NextResponse.json(
      { surah: meta, verses, hasMushafDisplay: displayByAyah.size > 0 },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not load surah verses.' }, { status: 500 });
  }
}
