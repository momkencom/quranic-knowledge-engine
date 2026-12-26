import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { buildSearchRequest, qulWordSearchSql } from '@/lib/qke-qul';

export const dynamic = 'force-dynamic';

const WORD_SEARCH_PATH = 'quran-script/uthmani-simple-word-by-word/uthmani-simple.json.zip';
const WORD_DISPLAY_PATH = 'quran-script/uthmani-word-by-word/uthmani.json.zip';

export async function GET(request: Request) {
  let search;
  try {
    search = buildSearchRequest(Object.fromEntries(new URL(request.url).searchParams.entries()));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid search request.' }, { status: 400 });
  }
  try {
    const db = getDb();
    if (db.driver === 'postgres') {
      const sql = qulWordSearchSql(search);
      const [count, result] = await Promise.all([
        db.query<{ total: number | string }>(sql.countText, sql.countValues),
        db.query(sql.text, sql.values)
      ]);
      return NextResponse.json({
        query: search.query,
        mode: search.mode,
        normalized: search.normalize,
        pagination: { limit: search.limit, offset: search.offset, total: Number(count.rows[0]?.total ?? 0) },
        results: result.rows
      }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const clauses: string[] = [
      `s.record_kind = 'word_text'`,
      `s.text_search IS NOT NULL`,
      `length(trim(s.text_search)) > 0`,
      `sd.imported = 1`,
      `sd.resource_path = '${WORD_SEARCH_PATH}'`
    ];
    const params: unknown[] = [];
    const bind = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const q = search.searchQuery;
    if (search.mode === 'exact' || search.mode === 'word') {
      clauses.push(`s.text_search = ${bind(q)}`);
    } else {
      clauses.push(`s.text_search LIKE ${bind(`%${q}%`)}`);
    }
    if (search.surah !== null) clauses.push(`s.surah_number = ${bind(search.surah)}`);
    if (search.fromAyah !== null) clauses.push(`s.ayah_number >= ${bind(search.fromAyah)}`);
    if (search.toAyah !== null) clauses.push(`s.ayah_number <= ${bind(search.toAyah)}`);

    const fromSql = `FROM qke_qul_records s
      JOIN qke_qul_datasets sd ON sd.dataset_key = s.dataset_key
      JOIN qke_qul_records d ON d.record_kind = 'word_text'
        AND d.dataset_key = (SELECT dataset_key FROM qke_qul_datasets WHERE resource_path = '${WORD_DISPLAY_PATH}' AND imported = 1)
        AND d.surah_number = s.surah_number AND d.ayah_number = s.ayah_number AND d.word_position = s.word_position
      WHERE ${clauses.join(' AND ')}`;

    const countValues = [...params];
    const limitIdx = bind(search.limit);
    const offsetIdx = bind(search.offset);
    const [count, result] = await Promise.all([
      db.query<{ total: number | string }>(`SELECT COUNT(*) AS total ${fromSql}`, countValues),
      db.query(
        `SELECT s.record_key AS source_record_key, s.surah_number, s.ayah_number, s.word_position,
                d.text_original, NULL AS word_occurrence_id
         ${fromSql} ORDER BY s.surah_number, s.ayah_number, s.word_position LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
        params
      )
    ]);

    return NextResponse.json({
      query: search.query,
      mode: search.mode,
      normalized: search.normalize,
      pagination: { limit: search.limit, offset: search.offset, total: Number(count.rows[0]?.total ?? 0) },
      results: result.rows
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Word search query failed.' }, { status: 500 });
  }
}
