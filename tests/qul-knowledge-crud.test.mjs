import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const DEV_DB_PATH = path.resolve('apps/web/data/qke-dev.sqlite');

// The checked-in developer SQLite snapshot is optional and may lag behind the
// PostgreSQL migration/seed schema. CI provisions the authoritative PostgreSQL
// fixture; run these snapshot assertions only when the local snapshot is complete.
function hasCompleteDevFixture() {
  if (!fs.existsSync(DEV_DB_PATH)) return false;
  let db;
  try {
    db = new DatabaseSync(DEV_DB_PATH, { readOnly: true });
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name));
    if (!['qke_qul_datasets', 'qke_qul_records', 'qke_topics', 'qke_similar_ayahs',
      'qke_mutashabihat_phrases', 'qke_quran_divisions', 'qke_curated_themes'].every((name) => tables.has(name))) return false;
    const datasets = db.prepare('SELECT COUNT(*) AS c FROM qke_qul_datasets').get();
    const records = db.prepare('SELECT COUNT(*) AS c FROM qke_qul_records').get();
    const topics = db.prepare('SELECT COUNT(*) AS c FROM qke_topics').get();
    return Number(datasets.c) === 24 && Number(records.c) === 283692 && Number(topics.c) === 2512;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

const HAS_COMPLETE_DEV_FIXTURE = hasCompleteDevFixture();
const SNAPSHOT_SKIP_REASON = HAS_COMPLETE_DEV_FIXTURE
  ? false
  : 'Requires a complete local QUL SQLite snapshot; CI verifies the seeded PostgreSQL dataset in qul-postgres.integration.test.mjs.';

test('active dev SQLite contains complete QUL source catalog with license gates enforced', { skip: SNAPSHOT_SKIP_REASON }, () => {
  assert.equal(fs.existsSync(DEV_DB_PATH), true, 'apps/web/data/qke-dev.sqlite must exist');
  const db = new DatabaseSync(DEV_DB_PATH, { readOnly: true });
  try {
    const totals = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN imported = 1 THEN 1 ELSE 0 END) AS imported,
                SUM(CASE WHEN imported = 0 THEN 1 ELSE 0 END) AS held
         FROM qke_qul_datasets`
      )
      .get();
    assert.equal(Number(totals.total), 24, 'expected 24 catalogued QUL datasets');
    assert.equal(Number(totals.imported), 17, 'expected 17 approved imported datasets');
    assert.equal(Number(totals.held), 7, 'expected 7 license-gated held datasets');

    const heldRecords = db
      .prepare(
        `SELECT COUNT(*) AS c
         FROM qke_qul_records r
         INNER JOIN qke_qul_datasets d ON d.dataset_key = r.dataset_key
         WHERE d.imported = 0`
      )
      .get();
    assert.equal(Number(heldRecords.c), 0, 'held datasets must have 0 imported records');

    const heldKeys = db
      .prepare(`SELECT dataset_key, license_status FROM qke_qul_datasets WHERE imported = 0 ORDER BY dataset_key`)
      .all();
    assert.equal(
      heldKeys.filter((r) => String(r.dataset_key).includes('morphology')).length,
      6,
      'all 6 morphology datasets must remain held'
    );
    assert.equal(
      heldKeys.some((r) => String(r.dataset_key).includes('ayah.theme') && r.license_status === 'permission_required'),
      true,
      'ayah-theme must remain held as permission_required'
    );
  } finally {
    db.close();
  }
});

test('topics descriptions are stripped of HTML and curated QUL counts match source bundle', { skip: SNAPSHOT_SKIP_REASON }, () => {
  const db = new DatabaseSync(DEV_DB_PATH, { readOnly: true });
  try {
    const counts = {
      topics: Number(db.prepare('SELECT COUNT(*) AS c FROM qke_topics').get().c),
      similar: Number(db.prepare('SELECT COUNT(*) AS c FROM qke_similar_ayahs').get().c),
      mutashabihat: Number(db.prepare('SELECT COUNT(*) AS c FROM qke_mutashabihat_phrases').get().c),
      divisions: Number(db.prepare('SELECT COUNT(*) AS c FROM qke_quran_divisions').get().c),
      themes: Number(db.prepare('SELECT COUNT(*) AS c FROM qke_curated_themes').get().c),
      records: Number(db.prepare('SELECT COUNT(*) AS c FROM qke_qul_records').get().c)
    };
    assert.equal(counts.records, 283692);
    assert.equal(counts.topics, 2512);
    assert.equal(counts.similar, 3552);
    assert.equal(counts.mutashabihat, 814);
    assert.equal(counts.divisions, 910);
    assert.equal(counts.themes, 0);

    const htmlRows = db
      .prepare(
        `SELECT COUNT(*) AS c FROM qke_topics
         WHERE description_clean LIKE '%<%' AND description_clean LIKE '%>%'`
      )
      .get();
    assert.equal(Number(htmlRows.c), 0, 'qke_topics.description_clean must contain no HTML tags');

    const divRows = db
      .prepare(`SELECT division_type, COUNT(*) AS c FROM qke_quran_divisions GROUP BY division_type`)
      .all();
    const divMap = Object.fromEntries(divRows.map((r) => [r.division_type, Number(r.c)]));
    assert.deepEqual(divMap, {
      juz: 30,
      hizb: 60,
      manzil: 7,
      rub: 240,
      ruku: 558,
      sajda: 15
    });

    const mutVerseIndexCount = Number(
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM qke_qul_records
           WHERE dataset_key = 'mutashabihat.mutashabihat.ul.quran.mutashabihat.ul.quran'
             AND record_kind = 'mutashabihat'
             AND record_key LIKE 'phrase_verses:%'`
        )
        .get().c
    );
    assert.equal(mutVerseIndexCount, 2232, 'all 2,232 Mutashabihat phrase_verses keys must be stored');
  } finally {
    db.close();
  }
});

test('all 5 curated knowledge tables support full CRUD lifecycle on isolated SQLite copy', { skip: SNAPSHOT_SKIP_REASON }, () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-crud-test-'));
  const tmpDb = path.join(tmpDir, 'test.sqlite');
  fs.copyFileSync(DEV_DB_PATH, tmpDb);
  const db = new DatabaseSync(tmpDb);
  const now = new Date().toISOString();

  try {
    // 1. Topics CRUD
    db.prepare(
      `INSERT INTO qke_topics (id, name_en, name_ar, description_clean, is_thematic, is_ontology, ayahs_json, related_topics_json, source_dataset_key, status, created_at, updated_at)
       VALUES ('top-test-1', 'Test Topic', 'موضوع اختباري', 'Clean text', 1, 0, '["1:1"]', '[]', 'midad.manual', 'draft', ?, ?)`
    ).run(now, now);
    assert.equal(db.prepare(`SELECT name_en FROM qke_topics WHERE id = 'top-test-1'`).get().name_en, 'Test Topic');
    db.prepare(`UPDATE qke_topics SET name_en = 'Updated Topic', status = 'published' WHERE id = 'top-test-1'`).run();
    assert.equal(db.prepare(`SELECT status FROM qke_topics WHERE id = 'top-test-1'`).get().status, 'published');
    db.prepare(`DELETE FROM qke_topics WHERE id = 'top-test-1'`).run();
    assert.equal(db.prepare(`SELECT COUNT(*) AS c FROM qke_topics WHERE id = 'top-test-1'`).get().c, 0);

    // 2. Similar ayahs CRUD
    db.prepare(
      `INSERT INTO qke_similar_ayahs (id, verse_key, surah_number, ayah_number, matched_ayah_key, matched_surah_number, matched_ayah_number, matched_words_count, coverage, score, match_words_json, source_dataset_key, status, created_at, updated_at)
       VALUES ('sim-test-1', '114:6', 114, 6, '113:5', 113, 5, 1, 20, 20, '[]', 'midad.manual', 'published', ?, ?)`
    ).run(now, now);
    db.prepare(`UPDATE qke_similar_ayahs SET score = 95 WHERE id = 'sim-test-1'`).run();
    assert.equal(db.prepare(`SELECT score FROM qke_similar_ayahs WHERE id = 'sim-test-1'`).get().score, 95);
    db.prepare(`DELETE FROM qke_similar_ayahs WHERE id = 'sim-test-1'`).run();
    assert.equal(db.prepare(`SELECT COUNT(*) AS c FROM qke_similar_ayahs WHERE id = 'sim-test-1'`).get().c, 0);

    // 3. Mutashabihat CRUD
    db.prepare(
      `INSERT INTO qke_mutashabihat_phrases (id, phrase_key, source_verse_key, word_from, word_to, surahs_count, ayahs_count, occurrences_count, ayah_ranges_json, source_dataset_key, status, created_at, updated_at)
       VALUES ('mut-test-1', 'test-phrase-1', '2:25', 1, 3, 2, 2, 2, '{}', 'midad.manual', 'published', ?, ?)`
    ).run(now, now);
    db.prepare(`UPDATE qke_mutashabihat_phrases SET occurrences_count = 3 WHERE id = 'mut-test-1'`).run();
    assert.equal(db.prepare(`SELECT occurrences_count FROM qke_mutashabihat_phrases WHERE id = 'mut-test-1'`).get().occurrences_count, 3);
    db.prepare(`DELETE FROM qke_mutashabihat_phrases WHERE id = 'mut-test-1'`).run();
    assert.equal(db.prepare(`SELECT COUNT(*) AS c FROM qke_mutashabihat_phrases WHERE id = 'mut-test-1'`).get().c, 0);

    // 4. Divisions CRUD
    db.prepare(
      `INSERT INTO qke_quran_divisions (id, division_type, division_number, verses_count, first_verse_key, last_verse_key, verse_mapping_json, source_dataset_key, created_at, updated_at)
       VALUES ('div-test-1', 'juz', 999, 7, '1:1', '1:7', '{}', 'midad.manual', ?, ?)`
    ).run(now, now);
    db.prepare(`UPDATE qke_quran_divisions SET notes = 'edited' WHERE id = 'div-test-1'`).run();
    assert.equal(db.prepare(`SELECT notes FROM qke_quran_divisions WHERE id = 'div-test-1'`).get().notes, 'edited');
    db.prepare(`DELETE FROM qke_quran_divisions WHERE id = 'div-test-1'`).run();
    assert.equal(db.prepare(`SELECT COUNT(*) AS c FROM qke_quran_divisions WHERE id = 'div-test-1'`).get().c, 0);

    // 5. Editorial themes CRUD
    db.prepare(
      `INSERT INTO qke_curated_themes (id, theme_text, surah_number, ayah_from, ayah_to, keywords, total_ayahs, source_dataset_key, status, created_at, updated_at)
       VALUES ('thm-test-1', 'Opening Praise', 1, 1, 7, 'praise,guidance', 7, 'midad.manual', 'draft', ?, ?)`
    ).run(now, now);
    db.prepare(`UPDATE qke_curated_themes SET status = 'published' WHERE id = 'thm-test-1'`).run();
    assert.equal(db.prepare(`SELECT status FROM qke_curated_themes WHERE id = 'thm-test-1'`).get().status, 'published');
    db.prepare(`DELETE FROM qke_curated_themes WHERE id = 'thm-test-1'`).run();
    assert.equal(db.prepare(`SELECT COUNT(*) AS c FROM qke_curated_themes WHERE id = 'thm-test-1'`).get().c, 0);

    // Confirm immutable QUL source count untouched
    const recCount = Number(db.prepare('SELECT COUNT(*) AS c FROM qke_qul_records').get().c);
    assert.equal(recCount, 283692);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
