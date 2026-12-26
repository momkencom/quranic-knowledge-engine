import {
  DashboardOverview,
  type DashboardActivityItem,
  type DashboardStats
} from '@/components/dashboard/dashboard-overview';
import { getCurrentUser } from '@/lib/qke-current-user';
import { getDb } from '@/lib/qke-db';
import { SURAH_META } from '@/lib/qke-surahs';

export const dynamic = 'force-dynamic';

const SURAH_RANGES: Array<[number, number, string]> = [
  [1, 12, '1–12'],
  [13, 24, '13–24'],
  [25, 36, '25–36'],
  [37, 48, '37–48'],
  [49, 60, '49–60'],
  [61, 72, '61–72'],
  [73, 84, '73–84'],
  [85, 96, '85–96'],
  [97, 105, '97–105'],
  [106, 114, '106–114']
];

const MAJOR_SURAHS = [1, 2, 3, 4, 5, 6, 7, 9, 18, 36];

async function getDashboardStats(includeActorLabels: boolean): Promise<DashboardStats | null> {
  try {
    const db = getDb();
    const isPg = db.driver === 'postgres';
    const boolTrue = isPg ? 'true' : '1';
    const emptyCount = { rows: [{ c: 0 }] };
    const [
      versesRes,
      wordsRes,
      datasetsRes,
      approvedDatasetsRes,
      pendingReviewsRes,
      reviewedAnalysesRes,
      collectionsRes,
      surahCountsRes,
      importsRes,
      reviewEventsRes,
      licenseEventsRes,
      qulSummaryRes,
      qulEditionsRes,
      qulVersesRes,
      qulWordsRes,
      qulSurahCountsRes,
      qulRecentRes,
      mushafVersesRes,
      topicsRes,
      similarRes,
      mutashabihatRes,
      divisionsRes,
      themesRes
    ] = await Promise.all([
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_search_verse_documents'),
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM quran_word_occurrences'),
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_morphology_source_datasets'),
      db.query<{ c: number | string }>(
        "SELECT COUNT(*) AS c FROM qke_morphology_source_datasets WHERE license_status = 'approved'"
      ),
      db.query<{ c: number | string }>(
        "SELECT COUNT(*) AS c FROM word_analyses WHERE review_status IN ('unreviewed', 'suggested')"
      ),
      db.query<{ c: number | string }>(
        "SELECT COUNT(*) AS c FROM word_analyses WHERE review_status = 'reviewed'"
      ),
      db.query<{ c: number | string }>(
        "SELECT COUNT(*) AS c FROM qke_pattern_collections WHERE review_status IN ('approved', 'published')"
      ),
      db.query<{ surah_number: number | string; c: number | string }>(
        `SELECT surah_number, COUNT(*) AS c
         FROM qke_search_verse_documents
         WHERE import_batch_id = (
           SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1
         )
         GROUP BY surah_number`
      ),
      db.query<{ id: string; source_filename: string | null; status: string; created_at: string | null; completed_at: string | null }>(
        'SELECT id, source_filename, status, created_at, completed_at FROM import_batches ORDER BY COALESCE(completed_at, created_at) DESC LIMIT 6'
      ),
      db.query<{ id: string; new_status: string; reviewer_label: string; created_at: string | null }>(
        'SELECT id, new_status, reviewer_label, created_at FROM qke_morphology_review_events ORDER BY created_at DESC LIMIT 6'
      ),
      db.query<{ id: string; new_status: string; reviewer_label: string; created_at: string | null }>(
        'SELECT id, new_status, reviewer_label, created_at FROM qke_morphology_license_events ORDER BY created_at DESC LIMIT 6'
      ),
      db
        .query<{ total: number | string; approved: number | string }>(
          `SELECT COUNT(*) AS total,
                  SUM(CASE WHEN imported = ${boolTrue} THEN 1 ELSE 0 END) AS approved
           FROM qke_qul_datasets`
        )
        .catch(() => ({ rows: [{ total: 0, approved: 0 }] })),
      db
        .query<{ c: number | string }>(
          `SELECT COUNT(*) AS c
           FROM qke_qul_datasets
           WHERE resource_path LIKE 'quran-script/%' AND imported = ${boolTrue}`
        )
        .catch(() => emptyCount),
      db
        .query<{ c: number | string }>(
          `SELECT COUNT(*) AS c
           FROM qke_qul_records r
           JOIN qke_qul_datasets d ON d.dataset_key = r.dataset_key
           WHERE d.resource_path = 'quran-script/uthmani-ayah-by-ayah/uthmani.json.zip'
             AND d.imported = ${boolTrue}
             AND r.record_kind = 'verse_text'`
        )
        .catch(() => emptyCount),
      db
        .query<{ c: number | string }>(
          `SELECT COUNT(*) AS c
           FROM qke_qul_records r
           JOIN qke_qul_datasets d ON d.dataset_key = r.dataset_key
           WHERE d.resource_path = 'quran-script/uthmani-word-by-word/uthmani.json.zip'
             AND d.imported = ${boolTrue}
             AND r.record_kind = 'word_text'`
        )
        .catch(() => emptyCount),
      db
        .query<{ surah_number: number | string; c: number | string }>(
          `SELECT r.surah_number, COUNT(*) AS c
           FROM qke_qul_records r
           JOIN qke_qul_datasets d ON d.dataset_key = r.dataset_key
           WHERE d.resource_path = 'quran-script/uthmani-ayah-by-ayah/uthmani.json.zip'
             AND d.imported = ${boolTrue}
             AND r.record_kind = 'verse_text'
             AND r.surah_number IS NOT NULL
           GROUP BY r.surah_number`
        )
        .catch(() => ({ rows: [] })),
      db
        .query<{ dataset_key: string; resource_path: string; license_label: string; imported_at: string | null }>(
          `SELECT dataset_key, resource_path, license_label, imported_at
           FROM qke_qul_datasets
           WHERE imported = ${boolTrue} AND imported_at IS NOT NULL
           ORDER BY imported_at DESC
           LIMIT 6`
        )
        .catch(() => ({ rows: [] })),
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_mushaf_display_verses').catch(() => emptyCount),
      db.query<{ c: number | string }>("SELECT COUNT(*) AS c FROM qke_topics WHERE status = 'published'").catch(() => emptyCount),
      db.query<{ c: number | string }>("SELECT COUNT(*) AS c FROM qke_similar_ayahs WHERE status = 'published'").catch(() => emptyCount),
      db.query<{ c: number | string }>("SELECT COUNT(*) AS c FROM qke_mutashabihat_phrases WHERE status = 'published'").catch(() => emptyCount),
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_quran_divisions').catch(() => emptyCount),
      db.query<{ c: number | string }>("SELECT COUNT(*) AS c FROM qke_curated_themes WHERE status = 'published'").catch(() => emptyCount)
    ]);

    const searchVersesCount = Number(versesRes.rows[0]?.c ?? 0);
    const qulVersesCount = Number(qulVersesRes.rows[0]?.c ?? 0);
    const usingQulSurahCounts = surahCountsRes.rows.length === 0 && qulSurahCountsRes.rows.length > 0;
    const effectiveSurahRows = usingQulSurahCounts ? qulSurahCountsRes.rows : surahCountsRes.rows;

    const bySurah = new Map<number, number>();
    for (const r of effectiveSurahRows) {
      bySurah.set(Number(r.surah_number), Number(r.c));
    }

    const referenceVerses = SURAH_META.reduce((acc, s) => acc + s.ayahCount, 0);
    let makkanIndexed = 0;
    let makkanTotal = 0;
    let madinanIndexed = 0;
    let madinanTotal = 0;
    for (const s of SURAH_META) {
      const idx = bySurah.get(s.number) ?? 0;
      if (s.revelation === 'makkah') {
        makkanTotal += s.ayahCount;
        makkanIndexed += idx;
      } else {
        madinanTotal += s.ayahCount;
        madinanIndexed += idx;
      }
    }

    const coverageBuckets = SURAH_RANGES.map(([start, end, label]) => {
      let indexed = 0;
      let reference = 0;
      for (const s of SURAH_META) {
        if (s.number >= start && s.number <= end) {
          reference += s.ayahCount;
          indexed += bySurah.get(s.number) ?? 0;
        }
      }
      return { label, indexed, reference };
    });

    const topSurahs = MAJOR_SURAHS.map((num) => {
      const meta = SURAH_META[num - 1]!;
      return {
        number: meta.number,
        nameAr: meta.nameAr,
        nameEn: meta.nameEn,
        revelation: meta.revelation,
        indexed: bySurah.get(meta.number) ?? 0,
        total: meta.ayahCount
      };
    });

    const activity: DashboardActivityItem[] = [
      ...importsRes.rows.map((r) => ({
        id: r.id,
        kind: 'import' as const,
        titleAr: 'دفعة استيراد المصحف',
        titleEn: 'Quran archive import',
        meta: includeActorLabels && r.source_filename ? r.source_filename : 'Uthmani JSON archive',
        status: r.status,
        timestamp: r.completed_at ?? r.created_at
      })),
      ...qulRecentRes.rows.map((r) => ({
        id: `qul-${r.dataset_key}`,
        kind: 'import' as const,
        titleAr: 'مزامنة مصدر QUL معرفي',
        titleEn: 'QUL dataset synced',
        meta: includeActorLabels ? `${r.resource_path} · ${r.license_label}` : r.resource_path,
        status: 'imported',
        timestamp: r.imported_at
      })),
      ...reviewEventsRes.rows.map((r) => ({
        id: r.id,
        kind: 'review' as const,
        titleAr: 'قرار مراجعة صرفية',
        titleEn: 'Morphology review decision',
        meta: includeActorLabels ? r.reviewer_label : 'Scholarly review',
        status: r.new_status,
        timestamp: r.created_at
      })),
      ...licenseEventsRes.rows.map((r) => ({
        id: r.id,
        kind: 'license' as const,
        titleAr: 'مراجعة ترخيص مصدر',
        titleEn: 'Source license review',
        meta: includeActorLabels ? r.reviewer_label : 'License governance',
        status: r.new_status,
        timestamp: r.created_at
      }))
    ]
      .sort((a, b) => {
        const ta = a.timestamp ? Date.parse(a.timestamp) : 0;
        const tb = b.timestamp ? Date.parse(b.timestamp) : 0;
        return tb - ta;
      })
      .slice(0, 12);

    const morphDatasets = Number(datasetsRes.rows[0]?.c ?? 0);
    const morphApproved = Number(approvedDatasetsRes.rows[0]?.c ?? 0);
    const qulDatasetsTotal = Number(qulSummaryRes.rows[0]?.total ?? 0);
    const qulDatasetsApproved = Number(qulSummaryRes.rows[0]?.approved ?? 0);
    const qulDatasetsHeld = Math.max(0, qulDatasetsTotal - qulDatasetsApproved);
    const wordOccurrences = Number(wordsRes.rows[0]?.c ?? 0);
    const qulWords = Number(qulWordsRes.rows[0]?.c ?? 0);

    return {
      verses: searchVersesCount > 0 ? searchVersesCount : qulVersesCount,
      referenceVerses,
      words: wordOccurrences > 0 ? wordOccurrences : qulWords,
      collections: Number(collectionsRes.rows[0]?.c ?? 0),
      datasets: morphDatasets + qulDatasetsTotal,
      approvedDatasets: morphApproved + qulDatasetsApproved,
      pendingReviews: Number(pendingReviewsRes.rows[0]?.c ?? 0),
      reviewedAnalyses: Number(reviewedAnalysesRes.rows[0]?.c ?? 0),
      activeUsers: null,
      makkanIndexed,
      makkanTotal,
      madinanIndexed,
      madinanTotal,
      coverageBuckets,
      topSurahs,
      recentActivity: activity,
      qulDatasetsTotal,
      qulDatasetsApproved,
      qulDatasetsHeld,
      scriptEditionsCount: Number(qulEditionsRes.rows[0]?.c ?? 0),
      mushafDisplayVerses: Number(mushafVersesRes.rows[0]?.c ?? 0),
      topicsCount: Number(topicsRes.rows[0]?.c ?? 0),
      similarAyahsCount: Number(similarRes.rows[0]?.c ?? 0),
      mutashabihatCount: Number(mutashabihatRes.rows[0]?.c ?? 0),
      divisionsCount: Number(divisionsRes.rows[0]?.c ?? 0),
      curatedThemesCount: Number(themesRes.rows[0]?.c ?? 0),
      verseSource: searchVersesCount > 0 ? 'batch' : 'qul'
    };
  } catch {
    return null;
  }
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const currentUser = await getCurrentUser();
  const stats = await getDashboardStats(Boolean(currentUser));
  return <DashboardOverview locale={locale} stats={stats} currentUser={currentUser} />;
}
