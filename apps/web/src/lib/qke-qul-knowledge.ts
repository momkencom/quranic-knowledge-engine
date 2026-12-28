import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateBearer, authenticateSessionToken } from '@/lib/qke-auth';
import { getDb, newUuid } from '@/lib/qke-db';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export type KnowledgeResource = 'topics' | 'similar' | 'mutashabihat' | 'divisions' | 'themes';

export const KNOWLEDGE_RESOURCES: readonly KnowledgeResource[] = [
  'topics',
  'similar',
  'mutashabihat',
  'divisions',
  'themes'
];

export function isKnowledgeResource(value: string): value is KnowledgeResource {
  return (KNOWLEDGE_RESOURCES as readonly string[]).includes(value);
}

export function canManageKnowledge(permissions: readonly string[]): boolean {
  const set = new Set(permissions);
  return (
    set.has('qke.quran.import') ||
    set.has('qke.morphology.review.decide') ||
    set.has('qke.users.manage') ||
    set.has('qke.mcp.manage')
  );
}

export function getCookieValue(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get('cookie') ?? '';
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export async function requireKnowledgeAdmin(request: Request) {
  let user = await authenticateBearer(request);
  if (!user) {
    const sessionToken = getCookieValue(request, SESSION_COOKIE);
    if (sessionToken) {
      user = await authenticateSessionToken(sessionToken);
    }
  }
  if (!user) {
    return { error: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }) };
  }
  if (!canManageKnowledge(user.permissions)) {
    return { error: NextResponse.json({ error: 'Dataset management permission required.' }, { status: 403 }) };
  }
  return { user };
}

export function parseSafeJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

const verseKeySchema = z.string().trim().regex(/^([1-9]|[1-9]\d|10\d|11[0-4]):[1-9]\d{0,2}$/, 'Use S:A format (e.g. 2:255)');
const statusSchema = z.enum(['draft', 'published', 'archived']);

export function parseVerseKey(verseKey: string): { surah: number; ayah: number } {
  const [s, a] = verseKey.split(':');
  return { surah: Number(s), ayah: Number(a) };
}

export const topicCreateSchema = z.object({
  nameEn: z.string().trim().min(1).max(200),
  nameAr: z.string().trim().max(200).optional().nullable(),
  descriptionClean: z.string().trim().max(4000).optional().nullable(),
  wikiLink: z.string().trim().max(500).optional().nullable(),
  parentId: z.number().int().positive().optional().nullable(),
  isThematic: z.boolean().optional().default(false),
  isOntology: z.boolean().optional().default(false),
  ayahs: z.array(z.string().trim().max(32)).max(200).optional().default([]),
  relatedTopics: z.array(z.number().int().positive()).max(100).optional().default([]),
  status: statusSchema.optional().default('published')
});

export const topicUpdateSchema = topicCreateSchema.partial();

export const similarCreateSchema = z.object({
  verseKey: verseKeySchema,
  matchedAyahKey: verseKeySchema,
  matchedWordsCount: z.number().int().min(0).max(500).optional().default(1),
  coverage: z.number().int().min(0).max(100).optional().default(50),
  score: z.number().int().min(0).max(100).optional().default(50),
  matchWords: z.array(z.unknown()).max(100).optional().default([]),
  status: statusSchema.optional().default('published')
});

export const similarUpdateSchema = similarCreateSchema.partial();

export const mutashabihatCreateSchema = z.object({
  phraseKey: z.string().trim().min(1).max(64),
  sourceVerseKey: verseKeySchema,
  wordFrom: z.number().int().min(1).max(500).optional().default(1),
  wordTo: z.number().int().min(1).max(500).optional().default(1),
  surahsCount: z.number().int().min(1).max(114).optional().default(1),
  ayahsCount: z.number().int().min(1).max(6236).optional().default(1),
  occurrencesCount: z.number().int().min(1).max(10000).optional().default(1),
  ayahRanges: z.record(z.string(), z.unknown()).optional().default({}),
  labelAr: z.string().trim().max(300).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
  status: statusSchema.optional().default('published')
});

export const mutashabihatUpdateSchema = mutashabihatCreateSchema.partial();

export const divisionCreateSchema = z.object({
  divisionType: z.enum(['juz', 'hizb', 'manzil', 'rub', 'ruku', 'sajda']),
  divisionNumber: z.number().int().min(1).max(1000),
  surahRukuNumber: z.number().int().min(1).max(1000).optional().nullable(),
  sajdahType: z.enum(['optional', 'required']).optional().nullable(),
  versesCount: z.number().int().min(0).max(6236).optional().default(1),
  firstVerseKey: verseKeySchema,
  lastVerseKey: verseKeySchema,
  verseMapping: z.record(z.string(), z.unknown()).optional().default({}),
  notes: z.string().trim().max(1000).optional().nullable()
});

export const divisionUpdateSchema = divisionCreateSchema.partial();

export const themeCreateSchema = z.object({
  themeText: z.string().trim().min(2).max(500),
  surahNumber: z.number().int().min(1).max(114),
  ayahFrom: z.number().int().min(1).max(286),
  ayahTo: z.number().int().min(1).max(286),
  keywords: z.string().trim().max(500).optional().default(''),
  notes: z.string().trim().max(2000).optional().nullable(),
  status: statusSchema.optional().default('published')
}).refine((val) => val.ayahTo >= val.ayahFrom, {
  message: 'ayahTo must be greater than or equal to ayahFrom.'
});

export const themeUpdateSchema = z.object({
  themeText: z.string().trim().min(2).max(500).optional(),
  surahNumber: z.number().int().min(1).max(114).optional(),
  ayahFrom: z.number().int().min(1).max(286).optional(),
  ayahTo: z.number().int().min(1).max(286).optional(),
  keywords: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(2000).optional().nullable(),
  status: statusSchema.optional()
});

function likeClause(column: string, paramIndex: number, isPostgres: boolean): string {
  return isPostgres ? `${column} ILIKE $${paramIndex}` : `LOWER(${column}) LIKE LOWER($${paramIndex})`;
}

export async function getKnowledgeSummary() {
  const db = getDb();
  const [dsRes, topicsRes, simRes, mutRes, divRes, themeRes] = await Promise.all([
    db
      .query<{ total: number | string; imported: number | string }>(
        `SELECT COUNT(*) AS total, SUM(CASE WHEN imported IN (1, true) THEN 1 ELSE 0 END) AS imported FROM qke_qul_datasets`
      )
      .catch(() => ({ rows: [{ total: 0, imported: 0 }] })),
    db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_topics').catch(() => ({ rows: [{ c: 0 }] })),
    db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_similar_ayahs').catch(() => ({ rows: [{ c: 0 }] })),
    db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_mutashabihat_phrases').catch(() => ({ rows: [{ c: 0 }] })),
    db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_quran_divisions').catch(() => ({ rows: [{ c: 0 }] })),
    db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_curated_themes').catch(() => ({ rows: [{ c: 0 }] }))
  ]);

  const totalDatasets = Number(dsRes.rows[0]?.total ?? 0);
  const importedDatasets = Number(dsRes.rows[0]?.imported ?? 0);

  return {
    datasets: totalDatasets,
    importedDatasets,
    heldDatasets: Math.max(0, totalDatasets - importedDatasets),
    topics: Number(topicsRes.rows[0]?.c ?? 0),
    similarAyahs: Number(simRes.rows[0]?.c ?? 0),
    mutashabihat: Number(mutRes.rows[0]?.c ?? 0),
    divisions: Number(divRes.rows[0]?.c ?? 0),
    themes: Number(themeRes.rows[0]?.c ?? 0)
  };
}

export async function listQulDatasets() {
  const db = getDb();
  const res = await db
    .query<{
      dataset_key: string;
      resource_path: string;
      source_url: string;
      license_label: string;
      license_url: string | null;
      license_status: string;
      imported: number | boolean;
      record_count: number | string;
      source_sha256: string;
      metadata: string | Record<string, unknown>;
      imported_at: string | null;
    }>(
      `SELECT dataset_key, resource_path, source_url, license_label, license_url,
              license_status, imported, record_count, source_sha256, metadata, imported_at
       FROM qke_qul_datasets
       ORDER BY imported DESC, license_status ASC, dataset_key ASC`
    )
    .catch(() => ({ rows: [] }));

  return res.rows.map((r) => ({
    datasetKey: r.dataset_key,
    resourcePath: r.resource_path,
    sourceUrl: r.source_url,
    licenseLabel: r.license_label,
    licenseUrl: r.license_url,
    licenseStatus: r.license_status,
    imported: r.imported === true || r.imported === 1,
    recordCount: Number(r.record_count ?? 0),
    sourceSha256: r.source_sha256.trim(),
    metadata: parseSafeJson(r.metadata, {}),
    importedAt: r.imported_at
  }));
}

export async function listKnowledgeItems(
  resource: KnowledgeResource,
  opts: {
    q?: string;
    status?: string;
    divisionType?: string;
    kind?: string;
    limit?: number;
    offset?: number;
    publicOnly?: boolean;
  }
) {
  const db = getDb();
  const isPg = db.driver === 'postgres';
  const limit = Math.min(100, Math.max(1, Number(opts.limit ?? 24) || 24));
  const offset = Math.max(0, Number(opts.offset ?? 0) || 0);
  const q = (opts.q ?? '').trim();
  const status = (opts.status ?? '').trim();
  const clauses: string[] = [];
  const params: unknown[] = [];
  const bind = (val: unknown) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (resource === 'topics') {
    if (opts.publicOnly) clauses.push(`status = 'published'`);
    else if (status && ['draft', 'published', 'archived'].includes(status)) clauses.push(`status = ${bind(status)}`);
    if (opts.kind === 'thematic') clauses.push(`is_thematic = ${isPg ? 'true' : '1'}`);
    if (opts.kind === 'ontology') clauses.push(`is_ontology = ${isPg ? 'true' : '1'}`);
    if (q) {
      const p = bind(`%${q}%`);
      clauses.push(`(${likeClause('name_en', params.length, isPg)} OR ${likeClause('COALESCE(name_ar, \'\')', params.length, isPg)} OR ${likeClause('COALESCE(description_clean, \'\')', params.length, isPg)})`);
      void p;
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number | string }>(`SELECT COUNT(*) AS total FROM qke_topics ${where}`, params);
    const limitIdx = bind(limit);
    const offsetIdx = bind(offset);
    const rowsRes = await db.query<Record<string, unknown>>(
      `SELECT id, topic_id, name_en, name_ar, parent_id, thematic_parent_id, ontology_parent_id,
              description_clean, wiki_link, is_thematic, is_ontology, ayahs_json, related_topics_json,
              source_dataset_key, status, created_at, updated_at
       FROM qke_topics ${where}
       ORDER BY name_en ASC
       LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
      params
    );
    return {
      total: Number(countRes.rows[0]?.total ?? 0),
      items: rowsRes.rows.map((r) => ({
        id: String(r.id),
        topicId: r.topic_id == null ? null : Number(r.topic_id),
        nameEn: String(r.name_en ?? ''),
        nameAr: r.name_ar ? String(r.name_ar) : null,
        parentId: r.parent_id == null ? null : Number(r.parent_id),
        descriptionClean: r.description_clean ? String(r.description_clean) : null,
        wikiLink: r.wiki_link ? String(r.wiki_link) : null,
        isThematic: r.is_thematic === true || r.is_thematic === 1,
        isOntology: r.is_ontology === true || r.is_ontology === 1,
        ayahs: parseSafeJson<string[]>(r.ayahs_json, []),
        relatedTopics: parseSafeJson<number[]>(r.related_topics_json, []),
        sourceDatasetKey: r.source_dataset_key ? String(r.source_dataset_key) : null,
        status: String(r.status ?? 'published'),
        updatedAt: String(r.updated_at ?? '')
      }))
    };
  }

  if (resource === 'similar') {
    if (opts.publicOnly) clauses.push(`status = 'published'`);
    else if (status && ['draft', 'published', 'archived'].includes(status)) clauses.push(`status = ${bind(status)}`);
    if (q) {
      const p = bind(`%${q}%`);
      clauses.push(`(${likeClause('verse_key', params.length, isPg)} OR ${likeClause('matched_ayah_key', params.length, isPg)})`);
      void p;
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number | string }>(`SELECT COUNT(*) AS total FROM qke_similar_ayahs ${where}`, params);
    const limitIdx = bind(limit);
    const offsetIdx = bind(offset);
    const rowsRes = await db.query<Record<string, unknown>>(
      `SELECT id, verse_key, surah_number, ayah_number, matched_ayah_key, matched_surah_number,
              matched_ayah_number, matched_words_count, coverage, score, match_words_json,
              source_dataset_key, status, created_at, updated_at
       FROM qke_similar_ayahs ${where}
       ORDER BY score DESC, surah_number ASC, ayah_number ASC
       LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
      params
    );
    return {
      total: Number(countRes.rows[0]?.total ?? 0),
      items: rowsRes.rows.map((r) => ({
        id: String(r.id),
        verseKey: String(r.verse_key),
        surahNumber: Number(r.surah_number),
        ayahNumber: Number(r.ayah_number),
        matchedAyahKey: String(r.matched_ayah_key),
        matchedSurahNumber: Number(r.matched_surah_number),
        matchedAyahNumber: Number(r.matched_ayah_number),
        matchedWordsCount: Number(r.matched_words_count ?? 0),
        coverage: Number(r.coverage ?? 0),
        score: Number(r.score ?? 0),
        matchWords: parseSafeJson<unknown[]>(r.match_words_json, []),
        sourceDatasetKey: r.source_dataset_key ? String(r.source_dataset_key) : null,
        status: String(r.status ?? 'published'),
        updatedAt: String(r.updated_at ?? '')
      }))
    };
  }

  if (resource === 'mutashabihat') {
    if (opts.publicOnly) clauses.push(`status = 'published'`);
    else if (status && ['draft', 'published', 'archived'].includes(status)) clauses.push(`status = ${bind(status)}`);
    if (q) {
      const p = bind(`%${q}%`);
      clauses.push(`(${likeClause('phrase_key', params.length, isPg)} OR ${likeClause('source_verse_key', params.length, isPg)} OR ${likeClause('COALESCE(label_ar, \'\')', params.length, isPg)})`);
      void p;
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number | string }>(`SELECT COUNT(*) AS total FROM qke_mutashabihat_phrases ${where}`, params);
    const limitIdx = bind(limit);
    const offsetIdx = bind(offset);
    const rowsRes = await db.query<Record<string, unknown>>(
      `SELECT id, phrase_key, source_verse_key, word_from, word_to, surahs_count, ayahs_count,
              occurrences_count, ayah_ranges_json, label_ar, notes, source_dataset_key, status,
              created_at, updated_at
       FROM qke_mutashabihat_phrases ${where}
       ORDER BY occurrences_count DESC, phrase_key ASC
       LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
      params
    );
    return {
      total: Number(countRes.rows[0]?.total ?? 0),
      items: rowsRes.rows.map((r) => ({
        id: String(r.id),
        phraseKey: String(r.phrase_key),
        sourceVerseKey: String(r.source_verse_key),
        wordFrom: Number(r.word_from ?? 1),
        wordTo: Number(r.word_to ?? 1),
        surahsCount: Number(r.surahs_count ?? 1),
        ayahsCount: Number(r.ayahs_count ?? 1),
        occurrencesCount: Number(r.occurrences_count ?? 1),
        ayahRanges: parseSafeJson<Record<string, unknown>>(r.ayah_ranges_json, {}),
        labelAr: r.label_ar ? String(r.label_ar) : null,
        notes: r.notes ? String(r.notes) : null,
        sourceDatasetKey: r.source_dataset_key ? String(r.source_dataset_key) : null,
        status: String(r.status ?? 'published'),
        updatedAt: String(r.updated_at ?? '')
      }))
    };
  }

  if (resource === 'divisions') {
    const dt = (opts.divisionType ?? '').trim();
    if (dt && ['juz', 'hizb', 'manzil', 'rub', 'ruku', 'sajda'].includes(dt)) {
      clauses.push(`division_type = ${bind(dt)}`);
    }
    if (q) {
      const p = bind(`%${q}%`);
      clauses.push(`(${likeClause('first_verse_key', params.length, isPg)} OR ${likeClause('last_verse_key', params.length, isPg)} OR ${likeClause('COALESCE(notes, \'\')', params.length, isPg)})`);
      void p;
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number | string }>(`SELECT COUNT(*) AS total FROM qke_quran_divisions ${where}`, params);
    const limitIdx = bind(limit);
    const offsetIdx = bind(offset);
    const rowsRes = await db.query<Record<string, unknown>>(
      `SELECT id, division_type, division_number, surah_ruku_number, sajdah_type, verses_count,
              first_verse_key, last_verse_key, verse_mapping_json, notes, source_dataset_key,
              created_at, updated_at
       FROM qke_quran_divisions ${where}
       ORDER BY division_type ASC, division_number ASC
       LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
      params
    );
    return {
      total: Number(countRes.rows[0]?.total ?? 0),
      items: rowsRes.rows.map((r) => ({
        id: String(r.id),
        divisionType: String(r.division_type),
        divisionNumber: Number(r.division_number),
        surahRukuNumber: r.surah_ruku_number == null ? null : Number(r.surah_ruku_number),
        sajdahType: r.sajdah_type ? String(r.sajdah_type) : null,
        versesCount: Number(r.verses_count ?? 0),
        firstVerseKey: String(r.first_verse_key),
        lastVerseKey: String(r.last_verse_key),
        verseMapping: parseSafeJson<Record<string, unknown>>(r.verse_mapping_json, {}),
        notes: r.notes ? String(r.notes) : null,
        sourceDatasetKey: r.source_dataset_key ? String(r.source_dataset_key) : null,
        updatedAt: String(r.updated_at ?? '')
      }))
    };
  }

  // themes
  if (opts.publicOnly) clauses.push(`status = 'published'`);
  else if (status && ['draft', 'published', 'archived'].includes(status)) clauses.push(`status = ${bind(status)}`);
  if (q) {
    const p = bind(`%${q}%`);
    clauses.push(`(${likeClause('theme_text', params.length, isPg)} OR ${likeClause('keywords', params.length, isPg)})`);
    void p;
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const countRes = await db.query<{ total: number | string }>(`SELECT COUNT(*) AS total FROM qke_curated_themes ${where}`, params);
  const limitIdx = bind(limit);
  const offsetIdx = bind(offset);
  const rowsRes = await db.query<Record<string, unknown>>(
    `SELECT id, theme_text, surah_number, ayah_from, ayah_to, keywords, total_ayahs,
            notes, source_dataset_key, status, created_at, updated_at
     FROM qke_curated_themes ${where}
     ORDER BY surah_number ASC, ayah_from ASC
     LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
    params
  );
  return {
    total: Number(countRes.rows[0]?.total ?? 0),
    items: rowsRes.rows.map((r) => ({
      id: String(r.id),
      themeText: String(r.theme_text),
      surahNumber: Number(r.surah_number),
      ayahFrom: Number(r.ayah_from),
      ayahTo: Number(r.ayah_to),
      keywords: String(r.keywords ?? ''),
      totalAyahs: Number(r.total_ayahs ?? 1),
      notes: r.notes ? String(r.notes) : null,
      sourceDatasetKey: r.source_dataset_key ? String(r.source_dataset_key) : null,
      status: String(r.status ?? 'draft'),
      updatedAt: String(r.updated_at ?? '')
    }))
  };
}

export async function getKnowledgeItem(
  resource: KnowledgeResource,
  id: string
): Promise<(Record<string, unknown> & { id: string }) | null> {
  const db = getDb();
  if (resource === 'topics') {
    const res = await db.query<Record<string, unknown>>(
      `SELECT id, topic_id, name_en, name_ar, parent_id, description_clean, wiki_link,
              is_thematic, is_ontology, ayahs_json, related_topics_json,
              source_dataset_key, status, created_at, updated_at
       FROM qke_topics WHERE id = $1 LIMIT 1`,
      [id]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      topicId: r.topic_id == null ? null : Number(r.topic_id),
      nameEn: String(r.name_en ?? ''),
      nameAr: r.name_ar ? String(r.name_ar) : null,
      parentId: r.parent_id == null ? null : Number(r.parent_id),
      descriptionClean: r.description_clean ? String(r.description_clean) : null,
      wikiLink: r.wiki_link ? String(r.wiki_link) : null,
      isThematic: r.is_thematic === true || r.is_thematic === 1,
      isOntology: r.is_ontology === true || r.is_ontology === 1,
      ayahs: parseSafeJson<string[]>(r.ayahs_json, []),
      relatedTopics: parseSafeJson<number[]>(r.related_topics_json, []),
      sourceDatasetKey: r.source_dataset_key ? String(r.source_dataset_key) : null,
      status: String(r.status ?? 'published'),
      updatedAt: String(r.updated_at ?? '')
    };
  }
  if (resource === 'similar') {
    const res = await db.query<Record<string, unknown>>(
      `SELECT id, verse_key, surah_number, ayah_number, matched_ayah_key, matched_surah_number,
              matched_ayah_number, matched_words_count, coverage, score, match_words_json,
              source_dataset_key, status, created_at, updated_at
       FROM qke_similar_ayahs WHERE id = $1 LIMIT 1`,
      [id]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      verseKey: String(r.verse_key),
      surahNumber: Number(r.surah_number),
      ayahNumber: Number(r.ayah_number),
      matchedAyahKey: String(r.matched_ayah_key),
      matchedSurahNumber: Number(r.matched_surah_number),
      matchedAyahNumber: Number(r.matched_ayah_number),
      matchedWordsCount: Number(r.matched_words_count ?? 0),
      coverage: Number(r.coverage ?? 0),
      score: Number(r.score ?? 0),
      matchWords: parseSafeJson<unknown[]>(r.match_words_json, []),
      sourceDatasetKey: r.source_dataset_key ? String(r.source_dataset_key) : null,
      status: String(r.status ?? 'published'),
      updatedAt: String(r.updated_at ?? '')
    };
  }
  if (resource === 'mutashabihat') {
    const res = await db.query<Record<string, unknown>>(
      `SELECT id, phrase_key, source_verse_key, word_from, word_to, surahs_count, ayahs_count,
              occurrences_count, ayah_ranges_json, label_ar, notes, source_dataset_key, status,
              created_at, updated_at
       FROM qke_mutashabihat_phrases WHERE id = $1 LIMIT 1`,
      [id]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      phraseKey: String(r.phrase_key),
      sourceVerseKey: String(r.source_verse_key),
      wordFrom: Number(r.word_from ?? 1),
      wordTo: Number(r.word_to ?? 1),
      surahsCount: Number(r.surahs_count ?? 1),
      ayahsCount: Number(r.ayahs_count ?? 1),
      occurrencesCount: Number(r.occurrences_count ?? 1),
      ayahRanges: parseSafeJson<Record<string, unknown>>(r.ayah_ranges_json, {}),
      labelAr: r.label_ar ? String(r.label_ar) : null,
      notes: r.notes ? String(r.notes) : null,
      sourceDatasetKey: r.source_dataset_key ? String(r.source_dataset_key) : null,
      status: String(r.status ?? 'published'),
      updatedAt: String(r.updated_at ?? '')
    };
  }
  if (resource === 'divisions') {
    const res = await db.query<Record<string, unknown>>(
      `SELECT id, division_type, division_number, surah_ruku_number, sajdah_type, verses_count,
              first_verse_key, last_verse_key, verse_mapping_json, notes, source_dataset_key,
              created_at, updated_at
       FROM qke_quran_divisions WHERE id = $1 LIMIT 1`,
      [id]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      divisionType: String(r.division_type),
      divisionNumber: Number(r.division_number),
      surahRukuNumber: r.surah_ruku_number == null ? null : Number(r.surah_ruku_number),
      sajdahType: r.sajdah_type ? String(r.sajdah_type) : null,
      versesCount: Number(r.verses_count ?? 0),
      firstVerseKey: String(r.first_verse_key),
      lastVerseKey: String(r.last_verse_key),
      verseMapping: parseSafeJson<Record<string, unknown>>(r.verse_mapping_json, {}),
      notes: r.notes ? String(r.notes) : null,
      sourceDatasetKey: r.source_dataset_key ? String(r.source_dataset_key) : null,
      updatedAt: String(r.updated_at ?? '')
    };
  }
  const res = await db.query<Record<string, unknown>>(
    `SELECT id, theme_text, surah_number, ayah_from, ayah_to, keywords, total_ayahs,
            notes, source_dataset_key, status, created_at, updated_at
     FROM qke_curated_themes WHERE id = $1 LIMIT 1`,
    [id]
  );
  const r = res.rows[0];
  if (!r) return null;
  return {
    id: String(r.id),
    themeText: String(r.theme_text),
    surahNumber: Number(r.surah_number),
    ayahFrom: Number(r.ayah_from),
    ayahTo: Number(r.ayah_to),
    keywords: String(r.keywords ?? ''),
    totalAyahs: Number(r.total_ayahs ?? 1),
    notes: r.notes ? String(r.notes) : null,
    sourceDatasetKey: r.source_dataset_key ? String(r.source_dataset_key) : null,
    status: String(r.status ?? 'draft'),
    updatedAt: String(r.updated_at ?? '')
  };
}

export async function createKnowledgeItem(
  resource: KnowledgeResource,
  body: unknown,
  actorLabel: string
) {
  const db = getDb();
  const isPg = db.driver === 'postgres';
  const now = new Date().toISOString();
  const id = `${resource.slice(0, 3)}-${newUuid().slice(0, 12)}`;

  if (resource === 'topics') {
    const parsed = topicCreateSchema.parse(body);
    const safeUrl = safeExternalUrl(parsed.wikiLink);
    if (parsed.wikiLink && !safeUrl) {
      throw new Error('Wiki link must use http:// or https://.');
    }
    await db.query(
      `INSERT INTO qke_topics (
        id, name_en, name_ar, parent_id, description_clean, wiki_link,
        is_thematic, is_ontology, ayahs_json, related_topics_json,
        source_dataset_key, status, updated_by, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'midad.manual',$11,$12,$13,$14)`,
      [
        id,
        parsed.nameEn,
        parsed.nameAr || null,
        parsed.parentId ?? null,
        parsed.descriptionClean || null,
        safeUrl,
        isPg ? parsed.isThematic : parsed.isThematic ? 1 : 0,
        isPg ? parsed.isOntology : parsed.isOntology ? 1 : 0,
        JSON.stringify(parsed.ayahs),
        JSON.stringify(parsed.relatedTopics),
        parsed.status,
        actorLabel,
        now,
        now
      ]
    );
    return { id };
  }

  if (resource === 'similar') {
    const parsed = similarCreateSchema.parse(body);
    const src = parseVerseKey(parsed.verseKey);
    const dst = parseVerseKey(parsed.matchedAyahKey);
    await db.query(
      `INSERT INTO qke_similar_ayahs (
        id, verse_key, surah_number, ayah_number, matched_ayah_key, matched_surah_number,
        matched_ayah_number, matched_words_count, coverage, score, match_words_json,
        source_dataset_key, status, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'midad.manual',$12,$13,$14)`,
      [
        id,
        parsed.verseKey,
        src.surah,
        src.ayah,
        parsed.matchedAyahKey,
        dst.surah,
        dst.ayah,
        parsed.matchedWordsCount,
        parsed.coverage,
        parsed.score,
        JSON.stringify(parsed.matchWords),
        parsed.status,
        now,
        now
      ]
    );
    return { id };
  }

  if (resource === 'mutashabihat') {
    const parsed = mutashabihatCreateSchema.parse(body);
    await db.query(
      `INSERT INTO qke_mutashabihat_phrases (
        id, phrase_key, source_verse_key, word_from, word_to, surahs_count,
        ayahs_count, occurrences_count, ayah_ranges_json, label_ar, notes,
        source_dataset_key, status, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'midad.manual',$12,$13,$14)`,
      [
        id,
        parsed.phraseKey,
        parsed.sourceVerseKey,
        parsed.wordFrom,
        Math.max(parsed.wordFrom, parsed.wordTo),
        parsed.surahsCount,
        parsed.ayahsCount,
        parsed.occurrencesCount,
        JSON.stringify(parsed.ayahRanges),
        parsed.labelAr || null,
        parsed.notes || null,
        parsed.status,
        now,
        now
      ]
    );
    return { id };
  }

  if (resource === 'divisions') {
    const parsed = divisionCreateSchema.parse(body);
    await db.query(
      `INSERT INTO qke_quran_divisions (
        id, division_type, division_number, surah_ruku_number, sajdah_type,
        verses_count, first_verse_key, last_verse_key, verse_mapping_json,
        notes, source_dataset_key, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'midad.manual',$11,$12)`,
      [
        id,
        parsed.divisionType,
        parsed.divisionNumber,
        parsed.surahRukuNumber ?? null,
        parsed.sajdahType ?? null,
        parsed.versesCount,
        parsed.firstVerseKey,
        parsed.lastVerseKey,
        JSON.stringify(parsed.verseMapping),
        parsed.notes || null,
        now,
        now
      ]
    );
    return { id };
  }

  const parsed = themeCreateSchema.parse(body);
  const totalAyahs = parsed.ayahTo - parsed.ayahFrom + 1;
  await db.query(
    `INSERT INTO qke_curated_themes (
      id, theme_text, surah_number, ayah_from, ayah_to, keywords,
      total_ayahs, notes, source_dataset_key, status, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'midad.manual',$9,$10,$11)`,
    [
      id,
      parsed.themeText,
      parsed.surahNumber,
      parsed.ayahFrom,
      parsed.ayahTo,
      parsed.keywords,
      totalAyahs,
      parsed.notes || null,
      parsed.status,
      now,
      now
    ]
  );
  return { id };
}

export async function updateKnowledgeItem(
  resource: KnowledgeResource,
  id: string,
  body: unknown,
  actorLabel: string
) {
  const db = getDb();
  const isPg = db.driver === 'postgres';
  const now = new Date().toISOString();

  const sets: string[] = [];
  const params: unknown[] = [];
  const push = (col: string, val: unknown) => {
    params.push(val);
    sets.push(`${col} = $${params.length}`);
  };

  let table = '';
  if (resource === 'topics') {
    table = 'qke_topics';
    const p = topicUpdateSchema.parse(body);
    if (p.nameEn !== undefined) push('name_en', p.nameEn);
    if (p.nameAr !== undefined) push('name_ar', p.nameAr || null);
    if (p.descriptionClean !== undefined) push('description_clean', p.descriptionClean || null);
    if (p.wikiLink !== undefined) {
      const safe = safeExternalUrl(p.wikiLink);
      if (p.wikiLink && !safe) throw new Error('Wiki link must use http:// or https://.');
      push('wiki_link', safe);
    }
    if (p.parentId !== undefined) push('parent_id', p.parentId);
    if (p.isThematic !== undefined) push('is_thematic', isPg ? p.isThematic : p.isThematic ? 1 : 0);
    if (p.isOntology !== undefined) push('is_ontology', isPg ? p.isOntology : p.isOntology ? 1 : 0);
    if (p.ayahs !== undefined) push('ayahs_json', JSON.stringify(p.ayahs));
    if (p.relatedTopics !== undefined) push('related_topics_json', JSON.stringify(p.relatedTopics));
    if (p.status !== undefined) push('status', p.status);
    push('updated_by', actorLabel);
  } else if (resource === 'similar') {
    table = 'qke_similar_ayahs';
    const p = similarUpdateSchema.parse(body);
    if (p.verseKey !== undefined) {
      const src = parseVerseKey(p.verseKey);
      push('verse_key', p.verseKey);
      push('surah_number', src.surah);
      push('ayah_number', src.ayah);
    }
    if (p.matchedAyahKey !== undefined) {
      const dst = parseVerseKey(p.matchedAyahKey);
      push('matched_ayah_key', p.matchedAyahKey);
      push('matched_surah_number', dst.surah);
      push('matched_ayah_number', dst.ayah);
    }
    if (p.matchedWordsCount !== undefined) push('matched_words_count', p.matchedWordsCount);
    if (p.coverage !== undefined) push('coverage', p.coverage);
    if (p.score !== undefined) push('score', p.score);
    if (p.matchWords !== undefined) push('match_words_json', JSON.stringify(p.matchWords));
    if (p.status !== undefined) push('status', p.status);
  } else if (resource === 'mutashabihat') {
    table = 'qke_mutashabihat_phrases';
    const p = mutashabihatUpdateSchema.parse(body);
    if (p.phraseKey !== undefined) push('phrase_key', p.phraseKey);
    if (p.sourceVerseKey !== undefined) push('source_verse_key', p.sourceVerseKey);
    if (p.wordFrom !== undefined) push('word_from', p.wordFrom);
    if (p.wordTo !== undefined) push('word_to', p.wordTo);
    if (p.surahsCount !== undefined) push('surahs_count', p.surahsCount);
    if (p.ayahsCount !== undefined) push('ayahs_count', p.ayahsCount);
    if (p.occurrencesCount !== undefined) push('occurrences_count', p.occurrencesCount);
    if (p.ayahRanges !== undefined) push('ayah_ranges_json', JSON.stringify(p.ayahRanges));
    if (p.labelAr !== undefined) push('label_ar', p.labelAr || null);
    if (p.notes !== undefined) push('notes', p.notes || null);
    if (p.status !== undefined) push('status', p.status);
  } else if (resource === 'divisions') {
    table = 'qke_quran_divisions';
    const p = divisionUpdateSchema.parse(body);
    if (p.divisionType !== undefined) push('division_type', p.divisionType);
    if (p.divisionNumber !== undefined) push('division_number', p.divisionNumber);
    if (p.surahRukuNumber !== undefined) push('surah_ruku_number', p.surahRukuNumber);
    if (p.sajdahType !== undefined) push('sajdah_type', p.sajdahType);
    if (p.versesCount !== undefined) push('verses_count', p.versesCount);
    if (p.firstVerseKey !== undefined) push('first_verse_key', p.firstVerseKey);
    if (p.lastVerseKey !== undefined) push('last_verse_key', p.lastVerseKey);
    if (p.verseMapping !== undefined) push('verse_mapping_json', JSON.stringify(p.verseMapping));
    if (p.notes !== undefined) push('notes', p.notes || null);
  } else {
    table = 'qke_curated_themes';
    const p = themeUpdateSchema.parse(body);
    if (p.themeText !== undefined) push('theme_text', p.themeText);
    if (p.surahNumber !== undefined) push('surah_number', p.surahNumber);
    if (p.ayahFrom !== undefined) push('ayah_from', p.ayahFrom);
    if (p.ayahTo !== undefined) push('ayah_to', p.ayahTo);
    if (p.keywords !== undefined) push('keywords', p.keywords);
    if (p.notes !== undefined) push('notes', p.notes || null);
    if (p.status !== undefined) push('status', p.status);
    if (p.ayahFrom !== undefined && p.ayahTo !== undefined) {
      push('total_ayahs', Math.max(1, p.ayahTo - p.ayahFrom + 1));
    }
  }

  push('updated_at', now);
  params.push(id);
  const res = await db.query(
    `UPDATE ${table} SET ${sets.join(', ')} WHERE id = $${params.length}`,
    params
  );
  return { updated: res.rowCount > 0 };
}

export async function deleteKnowledgeItem(resource: KnowledgeResource, id: string) {
  const db = getDb();
  const tableMap: Record<KnowledgeResource, string> = {
    topics: 'qke_topics',
    similar: 'qke_similar_ayahs',
    mutashabihat: 'qke_mutashabihat_phrases',
    divisions: 'qke_quran_divisions',
    themes: 'qke_curated_themes'
  };
  const res = await db.query(`DELETE FROM ${tableMap[resource]} WHERE id = $1`, [id]);
  return { deleted: res.rowCount > 0 };
}

export type VerseTopicRef = {
  id: string;
  nameEn: string;
  nameAr: string | null;
  isThematic: boolean;
  isOntology: boolean;
  descriptionClean: string | null;
};

export type VerseSimilarRef = {
  id: string;
  matchedAyahKey: string;
  matchedWordsCount: number;
  coverage: number;
  score: number;
};

export type VerseMutashabihatRef = {
  id: string;
  phraseKey: string;
  sourceVerseKey: string;
  wordFrom: number;
  wordTo: number;
  occurrencesCount: number;
  ayahsCount: number;
  labelAr: string | null;
  otherVerses: string[];
};

export type AyahKnowledgeEntry = {
  topics: VerseTopicRef[];
  similar: VerseSimilarRef[];
  mutashabihat: VerseMutashabihatRef[];
  sajdah?: 'optional' | 'required';
};

export type SurahKnowledgeContext = {
  surahNumber: number;
  surahDivisions: {
    juz: number[];
    hizb: number[];
    manzil: number[];
    rukuCount: number;
    sajdahAyahs: Array<{ ayah: number; sajdahType: 'optional' | 'required' }>;
  };
  byAyah: Record<string, AyahKnowledgeEntry>;
};

function expandAyahsForSurah(entries: string[], surahNumber: number): number[] {
  const prefix = `${surahNumber}:`;
  const ayahs: number[] = [];
  for (const raw of entries) {
    const trimmed = raw.trim();
    if (!trimmed.startsWith(prefix)) continue;
    const single = trimmed.match(/^(\d{1,3}):(\d{1,3})$/);
    if (single && Number(single[1]) === surahNumber) {
      ayahs.push(Number(single[2]));
      continue;
    }
    const shortRange = trimmed.match(/^(\d{1,3}):(\d{1,3})-(\d{1,3})$/);
    if (shortRange && Number(shortRange[1]) === surahNumber) {
      const start = Number(shortRange[2]);
      const end = Math.min(286, Number(shortRange[3]));
      for (let a = start; a <= end; a++) ayahs.push(a);
      continue;
    }
    const fullRange = trimmed.match(/^(\d{1,3}):(\d{1,3})-(\d{1,3}):(\d{1,3})$/);
    if (fullRange && Number(fullRange[1]) === surahNumber && Number(fullRange[3]) === surahNumber) {
      const start = Number(fullRange[2]);
      const end = Math.min(286, Number(fullRange[4]));
      for (let a = start; a <= end; a++) ayahs.push(a);
    }
  }
  return ayahs;
}

export async function getSurahKnowledgeContext(surahNumber: number): Promise<SurahKnowledgeContext> {
  const db = getDb();
  const isPg = db.driver === 'postgres';
  const surahStr = String(surahNumber);
  const surahPattern = `%${surahNumber}:%`;
  const jsonTextExpr = (col: string) => (isPg ? `${col}::text` : col);

  const [topicsRes, similarRes, mutRes, divRes] = await Promise.all([
    db
      .query<{
        id: string;
        name_en: string;
        name_ar: string | null;
        is_thematic: number | boolean;
        is_ontology: number | boolean;
        description_clean: string | null;
        ayahs_json: string | string[];
      }>(
        `SELECT id, name_en, name_ar, is_thematic, is_ontology, description_clean, ayahs_json
         FROM qke_topics
         WHERE status = 'published' AND ${jsonTextExpr('ayahs_json')} LIKE $1`,
        [surahPattern]
      )
      .catch(() => ({ rows: [] })),
    db
      .query<{
        id: string;
        ayah_number: number | string;
        matched_ayah_key: string;
        matched_words_count: number | string;
        coverage: number | string;
        score: number | string;
      }>(
        `SELECT id, ayah_number, matched_ayah_key, matched_words_count, coverage, score
         FROM qke_similar_ayahs
         WHERE status = 'published' AND surah_number = $1
         ORDER BY ayah_number ASC, score DESC`,
        [surahNumber]
      )
      .catch(() => ({ rows: [] })),
    db
      .query<{
        id: string;
        phrase_key: string;
        source_verse_key: string;
        word_from: number | string;
        word_to: number | string;
        occurrences_count: number | string;
        ayahs_count: number | string;
        label_ar: string | null;
        ayah_ranges_json: string | Record<string, unknown>;
      }>(
        `SELECT id, phrase_key, source_verse_key, word_from, word_to, occurrences_count,
                ayahs_count, label_ar, ayah_ranges_json
         FROM qke_mutashabihat_phrases
         WHERE status = 'published'
           AND (source_verse_key LIKE $1 OR ${jsonTextExpr('ayah_ranges_json')} LIKE $2)
         ORDER BY occurrences_count DESC`,
        [`${surahNumber}:%`, `%"${surahNumber}:%`]
      )
      .catch(() => ({ rows: [] })),
    db
      .query<{
        division_type: string;
        division_number: number | string;
        sajdah_type: string | null;
        first_verse_key: string;
        verse_mapping_json: string | Record<string, unknown>;
      }>(
        `SELECT division_type, division_number, sajdah_type, first_verse_key, verse_mapping_json
         FROM qke_quran_divisions
         ORDER BY division_type ASC, division_number ASC`
      )
      .catch(() => ({ rows: [] }))
  ]);

  const byAyah: Record<string, AyahKnowledgeEntry> = {};
  const ensure = (ayah: number): AyahKnowledgeEntry => {
    const k = String(ayah);
    let entry = byAyah[k];
    if (!entry) {
      entry = { topics: [], similar: [], mutashabihat: [] };
      byAyah[k] = entry;
    }
    return entry;
  };

  for (const t of topicsRes.rows) {
    const ayahs = parseSafeJson<string[]>(t.ayahs_json, []);
    const matchedAyahs = expandAyahsForSurah(Array.isArray(ayahs) ? ayahs : [], surahNumber);
    if (matchedAyahs.length === 0) continue;
    const item: VerseTopicRef = {
      id: String(t.id),
      nameEn: String(t.name_en ?? ''),
      nameAr: t.name_ar ? String(t.name_ar) : null,
      isThematic: t.is_thematic === true || t.is_thematic === 1,
      isOntology: t.is_ontology === true || t.is_ontology === 1,
      descriptionClean: t.description_clean ? String(t.description_clean) : null
    };
    for (const ayah of matchedAyahs) {
      const bucket = ensure(ayah).topics;
      if (!bucket.some((x) => x.id === item.id)) bucket.push(item);
    }
  }

  for (const s of similarRes.rows) {
    const ayah = Number(s.ayah_number);
    if (!Number.isInteger(ayah) || ayah < 1) continue;
    ensure(ayah).similar.push({
      id: String(s.id),
      matchedAyahKey: String(s.matched_ayah_key),
      matchedWordsCount: Number(s.matched_words_count ?? 0),
      coverage: Number(s.coverage ?? 0),
      score: Number(s.score ?? 0)
    });
  }

  for (const m of mutRes.rows) {
    const ranges = parseSafeJson<Record<string, unknown>>(m.ayah_ranges_json, {});
    const allRangeKeys = Object.keys(ranges);
    const hitAyahs = new Set<number>();

    const srcParts = parseVerseKey(String(m.source_verse_key));
    if (srcParts.surah === surahNumber && srcParts.ayah > 0) hitAyahs.add(srcParts.ayah);
    for (const rk of allRangeKeys) {
      const parts = rk.split(':');
      if (Number(parts[0]) === surahNumber && Number(parts[1]) > 0) {
        hitAyahs.add(Number(parts[1]));
      }
    }
    if (hitAyahs.size === 0) continue;

    for (const ayah of hitAyahs) {
      const currentKey = `${surahNumber}:${ayah}`;
      const otherVerses = [m.source_verse_key, ...allRangeKeys].filter(
        (vk, idx, arr) => vk && vk !== currentKey && arr.indexOf(vk) === idx
      );
      ensure(ayah).mutashabihat.push({
        id: String(m.id),
        phraseKey: String(m.phrase_key),
        sourceVerseKey: String(m.source_verse_key),
        wordFrom: Number(m.word_from ?? 1),
        wordTo: Number(m.word_to ?? 1),
        occurrencesCount: Number(m.occurrences_count ?? 1),
        ayahsCount: Number(m.ayahs_count ?? 1),
        labelAr: m.label_ar ? String(m.label_ar) : null,
        otherVerses: otherVerses.slice(0, 12)
      });
    }
  }

  const juzSet = new Set<number>();
  const hizbSet = new Set<number>();
  const manzilSet = new Set<number>();
  let rukuCount = 0;
  const sajdahAyahs: Array<{ ayah: number; sajdahType: 'optional' | 'required' }> = [];

  for (const d of divRes.rows) {
    const dt = String(d.division_type);
    const num = Number(d.division_number);
    if (dt === 'sajda') {
      const parts = parseVerseKey(String(d.first_verse_key));
      if (parts.surah === surahNumber && parts.ayah > 0) {
        const sajdahType: 'optional' | 'required' = d.sajdah_type === 'required' ? 'required' : 'optional';
        sajdahAyahs.push({ ayah: parts.ayah, sajdahType });
        ensure(parts.ayah).sajdah = sajdahType;
      }
      continue;
    }
    const mapping = parseSafeJson<Record<string, unknown>>(d.verse_mapping_json, {});
    if (Object.prototype.hasOwnProperty.call(mapping, surahStr)) {
      if (dt === 'juz') juzSet.add(num);
      else if (dt === 'hizb') hizbSet.add(num);
      else if (dt === 'manzil') manzilSet.add(num);
      else if (dt === 'ruku') rukuCount += 1;
    }
  }

  return {
    surahNumber,
    surahDivisions: {
      juz: [...juzSet].sort((a, b) => a - b),
      hizb: [...hizbSet].sort((a, b) => a - b),
      manzil: [...manzilSet].sort((a, b) => a - b),
      rukuCount,
      sajdahAyahs: sajdahAyahs.sort((a, b) => a.ayah - b.ayah)
    },
    byAyah
  };
}

export type ResolvedTopicVerseItem = {
  surahNumber: number;
  ayahNumber: number;
  text: string;
};

export type ResolvedTopicVerseGroup = {
  ref: string;
  surahNumber: number | null;
  ayahFrom: number | null;
  ayahTo: number | null;
  verses: ResolvedTopicVerseItem[];
};

export type PublicTopicSummaryRef = {
  id: string;
  topicId: number | null;
  nameEn: string;
  nameAr: string | null;
};

export type PublicTopicDetailResult = {
  topic: {
    id: string;
    topicId: number | null;
    nameEn: string;
    nameAr: string | null;
    parentId: number | null;
    descriptionClean: string | null;
    wikiLink: string | null;
    isThematic: boolean;
    isOntology: boolean;
    ayahs: string[];
    relatedTopics: number[];
    sourceDatasetKey: string | null;
    status: string;
    updatedAt: string;
  };
  parentTopic: PublicTopicSummaryRef | null;
  relatedTopics: PublicTopicSummaryRef[];
  verseGroups: ResolvedTopicVerseGroup[];
  totalRefs: number;
  offset: number;
  limit: number;
  hasMore: boolean;
};

type ParsedRefSpan = {
  ref: string;
  surahNumber: number | null;
  ayahFrom: number | null;
  ayahTo: number | null;
  pairs: Array<{ surah: number; ayah: number }>;
};

function parseRefSpan(raw: string): ParsedRefSpan {
  const ref = raw.trim();
  const single = ref.match(/^(\d{1,3}):(\d{1,3})$/);
  if (single) {
    const surah = Number(single[1]);
    const ayah = Number(single[2]);
    if (surah >= 1 && surah <= 114 && ayah >= 1 && ayah <= 286) {
      return { ref, surahNumber: surah, ayahFrom: ayah, ayahTo: ayah, pairs: [{ surah, ayah }] };
    }
  }
  const shortRange = ref.match(/^(\d{1,3}):(\d{1,3})-(\d{1,3})$/);
  if (shortRange) {
    const surah = Number(shortRange[1]);
    const start = Number(shortRange[2]);
    const end = Math.min(286, Number(shortRange[3]));
    if (surah >= 1 && surah <= 114 && start >= 1 && end >= start) {
      const cappedEnd = Math.min(end, start + 19);
      const pairs: Array<{ surah: number; ayah: number }> = [];
      for (let a = start; a <= cappedEnd; a += 1) pairs.push({ surah, ayah: a });
      return { ref, surahNumber: surah, ayahFrom: start, ayahTo: end, pairs };
    }
  }
  const fullRange = ref.match(/^(\d{1,3}):(\d{1,3})-(\d{1,3}):(\d{1,3})$/);
  if (fullRange && Number(fullRange[1]) === Number(fullRange[3])) {
    const surah = Number(fullRange[1]);
    const start = Number(fullRange[2]);
    const end = Math.min(286, Number(fullRange[4]));
    if (surah >= 1 && surah <= 114 && start >= 1 && end >= start) {
      const cappedEnd = Math.min(end, start + 19);
      const pairs: Array<{ surah: number; ayah: number }> = [];
      for (let a = start; a <= cappedEnd; a += 1) pairs.push({ surah, ayah: a });
      return { ref, surahNumber: surah, ayahFrom: start, ayahTo: end, pairs };
    }
  }
  return { ref, surahNumber: null, ayahFrom: null, ayahTo: null, pairs: [] };
}

export async function resolveTopicVerseGroups(
  refs: string[],
  offset = 0,
  limit = 24
): Promise<ResolvedTopicVerseGroup[]> {
  const safeOffset = Math.max(0, offset);
  const safeLimit = Math.min(100, Math.max(1, limit));
  const slice = refs.slice(safeOffset, safeOffset + safeLimit);
  if (slice.length === 0) return [];

  const spans = slice.map(parseRefSpan);
  const uniqueSurahs = Array.from(
    new Set(spans.flatMap((s) => (s.surahNumber ? [s.surahNumber] : [])))
  );
  if (uniqueSurahs.length === 0) {
    return spans.map((s) => ({
      ref: s.ref,
      surahNumber: s.surahNumber,
      ayahFrom: s.ayahFrom,
      ayahTo: s.ayahTo,
      verses: []
    }));
  }

  const db = getDb();
  const placeholders = uniqueSurahs.map((_, i) => `$${i + 1}`).join(', ');
  const textByKey = new Map<string, string>();

  const qulRes = await db
    .query<{ surah_number: number | string; ayah_number: number | string; text_original: string }>(
      `SELECT r.surah_number, r.ayah_number, r.text_original
       FROM qke_qul_records r
       WHERE r.dataset_key = (
         SELECT dataset_key FROM qke_qul_datasets
         WHERE resource_path = 'quran-script/uthmani-ayah-by-ayah/uthmani.json.zip'
           AND imported IN (1, true)
         LIMIT 1
       )
         AND r.record_kind = 'verse_text'
         AND r.surah_number IN (${placeholders})`,
      uniqueSurahs
    )
    .catch(() => ({ rows: [] }));

  for (const row of qulRes.rows) {
    const key = `${Number(row.surah_number)}:${Number(row.ayah_number)}`;
    if (row.text_original) textByKey.set(key, String(row.text_original));
  }

  if (textByKey.size === 0) {
    const docRes = await db
      .query<{ surah_number: number | string; ayah_number: number | string; text_original: string }>(
        `SELECT surah_number, ayah_number, text_original
         FROM qke_search_verse_documents
         WHERE surah_number IN (${placeholders})`,
        uniqueSurahs
      )
      .catch(() => ({ rows: [] }));
    for (const row of docRes.rows) {
      const key = `${Number(row.surah_number)}:${Number(row.ayah_number)}`;
      if (!textByKey.has(key) && row.text_original) {
        textByKey.set(key, String(row.text_original));
      }
    }
  }

  if (textByKey.size === 0) {
    const hafsRes = await db
      .query<{ surah_number: number | string; ayah_number: number | string; aya_text_emlaey: string }>(
        `SELECT surah_number, ayah_number, aya_text_emlaey
         FROM qke_mushaf_display_verses
         WHERE surah_number IN (${placeholders})`,
        uniqueSurahs
      )
      .catch(() => ({ rows: [] }));
    for (const row of hafsRes.rows) {
      const key = `${Number(row.surah_number)}:${Number(row.ayah_number)}`;
      if (!textByKey.has(key) && row.aya_text_emlaey) {
        textByKey.set(key, String(row.aya_text_emlaey));
      }
    }
  }

  return spans.map((s) => ({
    ref: s.ref,
    surahNumber: s.surahNumber,
    ayahFrom: s.ayahFrom,
    ayahTo: s.ayahTo,
    verses: s.pairs
      .map((pair) => {
        const text = textByKey.get(`${pair.surah}:${pair.ayah}`);
        return text
          ? { surahNumber: pair.surah, ayahNumber: pair.ayah, text }
          : null;
      })
      .filter((item): item is ResolvedTopicVerseItem => item !== null)
  }));
}

export async function getPublicTopicDetail(
  idOrTopicId: string,
  opts: { verseOffset?: number; verseLimit?: number } = {}
): Promise<PublicTopicDetailResult | null> {
  const key = idOrTopicId.trim();
  if (!key) return null;

  const db = getDb();
  const isNumeric = /^\d+$/.test(key);
  const res = await db.query<Record<string, unknown>>(
    isNumeric
      ? `SELECT id, topic_id, name_en, name_ar, parent_id, description_clean, wiki_link,
                is_thematic, is_ontology, ayahs_json, related_topics_json,
                source_dataset_key, status, updated_at
         FROM qke_topics
         WHERE status = 'published' AND (id = $1 OR topic_id = $2)
         LIMIT 1`
      : `SELECT id, topic_id, name_en, name_ar, parent_id, description_clean, wiki_link,
                is_thematic, is_ontology, ayahs_json, related_topics_json,
                source_dataset_key, status, updated_at
         FROM qke_topics
         WHERE status = 'published' AND id = $1
         LIMIT 1`,
    isNumeric ? [key, Number(key)] : [key]
  );

  const row = res.rows[0];
  if (!row) return null;

  const ayahs = parseSafeJson<string[]>(row.ayahs_json, []);
  const relatedIds = parseSafeJson<number[]>(row.related_topics_json, []).filter(
    (n) => typeof n === 'number' && Number.isInteger(n)
  );
  const parentNumericId = row.parent_id == null ? null : Number(row.parent_id);

  const verseOffset = Math.max(0, Number(opts.verseOffset ?? 0) || 0);
  const verseLimit = Math.min(100, Math.max(1, Number(opts.verseLimit ?? 24) || 24));

  const lookupNumericIds = Array.from(
    new Set([
      ...(parentNumericId ? [parentNumericId] : []),
      ...relatedIds.slice(0, 40)
    ])
  );

  const [verseGroups, relatedRowsRes] = await Promise.all([
    resolveTopicVerseGroups(Array.isArray(ayahs) ? ayahs : [], verseOffset, verseLimit),
    lookupNumericIds.length > 0
      ? db
          .query<{ id: string; topic_id: number | string; name_en: string; name_ar: string | null }>(
            `SELECT id, topic_id, name_en, name_ar
             FROM qke_topics
             WHERE status = 'published'
               AND topic_id IN (${lookupNumericIds.map((_, idx) => `$${idx + 1}`).join(', ')})`,
            lookupNumericIds
          )
          .catch(() => ({ rows: [] }))
      : Promise.resolve({ rows: [] })
  ]);

  const byTopicId = new Map<number, PublicTopicSummaryRef>();
  for (const r of relatedRowsRes.rows) {
    const tid = Number(r.topic_id);
    if (Number.isInteger(tid)) {
      byTopicId.set(tid, {
        id: String(r.id),
        topicId: tid,
        nameEn: String(r.name_en ?? ''),
        nameAr: r.name_ar ? String(r.name_ar) : null
      });
    }
  }

  const parentTopic = parentNumericId ? (byTopicId.get(parentNumericId) ?? null) : null;
  const relatedTopics = relatedIds
    .map((tid) => byTopicId.get(tid))
    .filter((item): item is PublicTopicSummaryRef => Boolean(item));

  const totalRefs = Array.isArray(ayahs) ? ayahs.length : 0;

  return {
    topic: {
      id: String(row.id),
      topicId: row.topic_id == null ? null : Number(row.topic_id),
      nameEn: String(row.name_en ?? ''),
      nameAr: row.name_ar ? String(row.name_ar) : null,
      parentId: parentNumericId,
      descriptionClean: row.description_clean ? String(row.description_clean) : null,
      wikiLink: row.wiki_link ? String(row.wiki_link) : null,
      isThematic: row.is_thematic === true || row.is_thematic === 1,
      isOntology: row.is_ontology === true || row.is_ontology === 1,
      ayahs: Array.isArray(ayahs) ? ayahs : [],
      relatedTopics: relatedIds,
      sourceDatasetKey: row.source_dataset_key ? String(row.source_dataset_key) : null,
      status: String(row.status ?? 'published'),
      updatedAt: String(row.updated_at ?? '')
    },
    parentTopic,
    relatedTopics,
    verseGroups,
    totalRefs,
    offset: verseOffset,
    limit: verseLimit,
    hasMore: verseOffset + verseGroups.length < totalRefs
  };
}
