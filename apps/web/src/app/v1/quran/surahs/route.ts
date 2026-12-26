import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { qulSurahIndexSql, qulSurahMetadataSql } from '@/lib/qke-qul';
import { SURAH_META } from '@/lib/qke-surahs';

export const dynamic = 'force-dynamic';

const VERSE_DISPLAY_RESOURCE = 'quran-script/uthmani-ayah-by-ayah/uthmani.json.zip';

export async function GET() {
  try {
    const db = getDb();
    if (db.driver !== 'postgres') {
      const [qulCounts, mushafCounts] = await Promise.all([
        db.query<{ surah_number: number | string; indexed_ayahs: number | string }>(
          `SELECT surah_number, COUNT(*) AS indexed_ayahs
           FROM qke_qul_records
           WHERE record_kind = 'verse_text'
             AND dataset_key = (
               SELECT dataset_key FROM qke_qul_datasets
               WHERE resource_path = $1 AND imported = 1
               LIMIT 1
             )
           GROUP BY surah_number
           ORDER BY surah_number`,
          [VERSE_DISPLAY_RESOURCE]
        ),
        db.query<{ surah_number: number | string; indexed_ayahs: number | string }>(
          `SELECT surah_number, COUNT(*) AS indexed_ayahs
           FROM qke_mushaf_display_verses
           GROUP BY surah_number
           ORDER BY surah_number`
        )
      ]);
      const byNum = new Map<number, number>();
      const sourceRows = qulCounts.rows.length > 0 ? qulCounts.rows : mushafCounts.rows;
      for (const row of sourceRows) {
        byNum.set(Number(row.surah_number), Number(row.indexed_ayahs));
      }
      const surahs = SURAH_META.map((meta) => ({
        number: meta.number,
        nameAr: meta.nameAr,
        nameEn: meta.nameEn,
        revelation: meta.revelation,
        ayahCount: meta.ayahCount,
        indexedAyahs: byNum.get(meta.number) ?? 0
      }));
      const totalIndexed = surahs.reduce((acc, s) => acc + s.indexedAyahs, 0);
      return NextResponse.json({ surahs, totalIndexed }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const [metadata, counts] = await Promise.all([
      db.query<{
        number: number | string;
        name_ar: string;
        name_en: string;
        revelation: string;
        ayah_count: number | string;
      }>(qulSurahMetadataSql().text),
      db.query<{ surah_number: number | string; indexed_ayahs: number | string }>(qulSurahIndexSql().text)
    ]);
    const byNum = new Map<number, number>();
    for (const row of counts.rows) byNum.set(Number(row.surah_number), Number(row.indexed_ayahs));
    const surahs = metadata.rows.map((row) => ({
      number: Number(row.number),
      nameAr: row.name_ar,
      nameEn: row.name_en,
      revelation: row.revelation === 'makkah' ? 'makkah' : 'madinah',
      ayahCount: Number(row.ayah_count),
      indexedAyahs: byNum.get(Number(row.number)) ?? 0
    }));
    const totalIndexed = surahs.reduce((acc, s) => acc + s.indexedAyahs, 0);
    return NextResponse.json({ surahs, totalIndexed }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load surah index.' }, { status: 500 });
  }
}
