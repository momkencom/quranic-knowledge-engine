#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  datasetKey,
  licenseFor,
  normalizeRecords,
  sqliteTables,
  unzipEntries
} from './seed-qul.mjs';
import { normalizeArabic } from '../packages/normalization/src/arabic.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_BUNDLE = path.join(REPO_ROOT, 'resources', 'qul-bundle.zip');
const RESOURCES_DIR = path.join(REPO_ROOT, 'resources');
const RESOURCE_SUBDIRS = [
  'ayah-topics',
  'mutashabihat',
  'quran-metadata',
  'quran-script',
  'similar-ayah'
];
const EXCLUDED_RESOURCE_PREFIXES = ['ayah-theme/', 'morphology/'];

export function isExcludedQulResource(resourcePath) {
  return EXCLUDED_RESOURCE_PREFIXES.some((prefix) => resourcePath.startsWith(prefix));
}
const CANONICAL_SOURCE_ID = '00000000-0000-4000-8200-000000000001';
const CANONICAL_BATCH_ID = '00000000-0000-4000-8300-000000000001';

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

export function deterministicUuid(seed) {
  const bytes = crypto.createHash('sha256').update(String(seed)).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function collectLooseResourceArchives(resourcesRoot = RESOURCES_DIR) {
  const archives = new Map();
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && /\.(json|db|sqlite)\.(zip|bz2)$/i.test(entry.name)) {
        const rel = path.relative(resourcesRoot, fullPath).split(path.sep).join('/');
        archives.set(rel, fs.readFileSync(fullPath));
      }
    }
  };
  for (const sub of RESOURCE_SUBDIRS) {
    walk(path.join(resourcesRoot, sub));
  }
  return archives;
}

export function resolveDbDriver(env = process.env) {
  const explicit = (env.DATABASE_DRIVER || '').trim().toLowerCase();
  if (explicit === 'sqlite') return 'sqlite';
  if (explicit === 'postgres' || explicit === 'postgresql') return 'postgres';
  const url = (env.DATABASE_URL || '').trim();
  if (env.NODE_ENV === 'production' && (url.startsWith('postgres://') || url.startsWith('postgresql://'))) {
    return 'postgres';
  }
  return 'sqlite';
}

export function resolveSqlitePath(env = process.env) {
  const configured = (env.SQLITE_PATH || '').trim();
  if (configured) {
    return path.isAbsolute(configured) ? configured : path.resolve(REPO_ROOT, configured);
  }
  const webDbPath = path.join(REPO_ROOT, 'apps', 'web', 'data', 'qke-dev.sqlite');
  const rootDbPath = path.join(REPO_ROOT, 'data', 'qke-dev.sqlite');
  if (fs.existsSync(webDbPath)) return webDbPath;
  return rootDbPath;
}

export function stripHtmlToCleanText(value) {
  if (!value || typeof value !== 'string') return null;
  const cleaned = value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function safeHttpsUrl(value) {
  if (!value || typeof value !== 'string') return null;
  let trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && /^[a-z0-9.-]+\.[a-z]{2,}\//i.test(trimmed)) {
    trimmed = 'https://' + trimmed;
  }
  trimmed = trimmed.replace(/^(https?:\/\/[^/]+)\/{2,}/i, '$1/');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function parseTopicAyahs(value) {
  if (Array.isArray(value)) {
    return [...new Set(value.map((v) => String(v ?? '').trim()).filter(Boolean))];
  }
  if (typeof value !== 'string') return [];
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    const parsed = safeJsonParse(trimmed, []);
    if (Array.isArray(parsed)) {
      return [...new Set(parsed.map((v) => String(v ?? '').trim()).filter(Boolean))];
    }
  }
  return [
    ...new Set(
      trimmed
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter((s) => /^\d{1,3}:\d{1,3}(?:-\d{1,3}(?::\d{1,3})?)?$/.test(s))
    )
  ];
}

export function parseRelatedTopicIds(value) {
  if (Array.isArray(value)) {
    return [...new Set(value.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0))];
  }
  if (typeof value !== 'string') return [];
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    const parsed = safeJsonParse(trimmed, []);
    if (Array.isArray(parsed)) {
      return [...new Set(parsed.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0))];
    }
  }
  return [
    ...new Set(
      trimmed
        .split(/[\s,;]+/)
        .map((s) => Number.parseInt(s.trim(), 10))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  ];
}

function parseVerseKeyParts(key) {
  const m = String(key ?? '').trim().match(/^(\d{1,3}):(\d{1,3})$/);
  if (!m) return null;
  const surah = Number.parseInt(m[1], 10);
  const ayah = Number.parseInt(m[2], 10);
  if (surah < 1 || surah > 114 || ayah < 1) return null;
  return { surah, ayah };
}

function safeJsonParse(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function sourceUrlFor(resourcePath) {
  const resource = resourcePath.replace(/\.(json|db|sqlite)\.(zip|bz2)$/i, '');
  return 'https://qul.tarteel.ai/resources/' + resource.replace(/\/[^/]+$/, '');
}

function flattenObject(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return Object.entries(value);
  if (Array.isArray(value)) return value.map((row, idx) => [String(idx + 1), row]);
  return [['1', value]];
}

export function loadQulBundle(bundlePath = DEFAULT_BUNDLE) {
  const hasBundle = Boolean(bundlePath && fs.existsSync(bundlePath));
  const resourcesRoot = path.dirname(bundlePath || DEFAULT_BUNDLE);
  const looseArchives = collectLooseResourceArchives(resourcesRoot);
  if (!hasBundle && looseArchives.size === 0) {
    throw new Error(`QUL bundle not found and no resource archives present: ${bundlePath}`);
  }
  const bundleBytes = hasBundle ? fs.readFileSync(bundlePath) : Buffer.alloc(0);
  const bundleSha256 = hasBundle ? sha256(bundleBytes) : sha256([...looseArchives.keys()].sort().join('\n'));
  const outer = hasBundle ? unzipEntries(bundleBytes) : new Map();

  for (const [relPath, looseBytes] of looseArchives) {
    if (outer.has(relPath)) {
      const bundleEntrySha = sha256(outer.get(relPath));
      const looseEntrySha = sha256(looseBytes);
      if (bundleEntrySha !== looseEntrySha) {
        throw new Error(`Checksum mismatch between bundle and unpacked resource archive for ${relPath}`);
      }
    } else {
      outer.set(relPath, looseBytes);
    }
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-qul-merge-'));

  const datasets = [];
  const topics = [];
  const similarPairs = [];
  const mutashabihatPhrases = [];
  const divisions = [];

  try {
    for (const [resourcePath, archive] of outer) {
      if (isExcludedQulResource(resourcePath)) continue;
      if (!/\.(json|db|sqlite)\.(zip|bz2)$/i.test(resourcePath)) continue;
      const isDb = /\.(db|sqlite)\.zip$/i.test(resourcePath);
      const siblingJson = resourcePath.replace(/\.(db|sqlite)\.zip$/i, '.json.zip');
      if (isDb && outer.has(siblingJson)) continue;

      const sqliteSiblingDb = resourcePath.replace(/\.json\.zip$/i, '.db.zip');
      const sqliteSiblingSq = resourcePath.replace(/\.json\.zip$/i, '.sqlite.zip');
      const sqliteSiblingPath = outer.has(sqliteSiblingDb)
        ? sqliteSiblingDb
        : outer.has(sqliteSiblingSq)
          ? sqliteSiblingSq
          : null;
      const sqliteSiblingSha256 = sqliteSiblingPath ? sha256(outer.get(sqliteSiblingPath)) : null;

      const key = datasetKey(resourcePath);
      const license = licenseFor(resourcePath);
      const inner = unzipEntries(archive);
      const innerEntries = [...inner.entries()].filter(
        ([name]) => !name.startsWith('__MACOSX/') && !name.endsWith('/')
      );
      if (innerEntries.length === 0) continue;

      const jsonFiles = innerEntries.filter(([name]) => name.endsWith('.json'));
      let rawEntries = [];
      const filesByName = new Map();

      if (jsonFiles.length > 0) {
        const multiple = jsonFiles.length > 1;
        for (const [innerName, bytes] of jsonFiles) {
          const parsed = JSON.parse(bytes.toString('utf8'));
          filesByName.set(path.basename(innerName), parsed);
          const flat = flattenObject(parsed);
          if (multiple) {
            const prefix = path.basename(innerName, '.json');
            rawEntries.push(
              ...flat.map(([k, v]) => [
                `${prefix}:${k}`,
                {
                  _file: prefix,
                  ...(v && typeof v === 'object' && !Array.isArray(v) ? v : { value: v })
                }
              ])
            );
          } else {
            rawEntries.push(...flat);
          }
        }
      } else {
        const [innerName, bytes] = innerEntries[0];
        if (innerName.endsWith('.db') || innerName.endsWith('.sqlite')) {
          const tables = sqliteTables(bytes, tempDir, key.replaceAll('.', '_') + '.sqlite');
          rawEntries = tables.flatMap(({ name, rows }) =>
            rows.map((row, idx) => [
              `${name}:${row.id ?? row.topic_id ?? row.verse_key ?? row.location ?? row.word_location ?? idx + 1}`,
              { _table: name, ...row }
            ])
          );

          if (resourcePath.startsWith('ayah-topics/') && license.status === 'approved') {
            const topicTable = tables.find((t) => t.name === 'topics');
            if (topicTable) {
              for (const row of topicTable.rows) {
                const tid = Number(row.topic_id);
                if (!Number.isInteger(tid)) continue;
                const ayahs = parseTopicAyahs(row.ayahs);
                const related = parseRelatedTopicIds(row.related_topics);
                topics.push({
                  id: `qul-topic-${tid}`,
                  topicId: tid,
                  nameEn: String(row.name ?? '').trim() || `Topic ${tid}`,
                  nameAr: row.arabic_name ? String(row.arabic_name).trim() : null,
                  parentId: row.parent_id == null ? null : Number(row.parent_id),
                  thematicParentId: row.thematic_parent_id == null ? null : Number(row.thematic_parent_id),
                  ontologyParentId: row.ontology_parent_id == null ? null : Number(row.ontology_parent_id),
                  descriptionClean: stripHtmlToCleanText(row.description),
                  wikiLink: safeHttpsUrl(row.wiki_link),
                  isThematic: Boolean(row.thematic),
                  isOntology: Boolean(row.ontology),
                  ayahs,
                  relatedTopics: related,
                  sourceDatasetKey: key
                });
              }
            }
          }
        }
      }

      if (resourcePath.startsWith('similar-ayah/') && license.status === 'approved' && filesByName.has('matching-ayah.json')) {
        const parsed = filesByName.get('matching-ayah.json');
        for (const [verseKey, matches] of Object.entries(parsed)) {
          const src = parseVerseKeyParts(verseKey);
          if (!src || !Array.isArray(matches)) continue;
          for (const match of matches) {
            const dst = parseVerseKeyParts(match.matched_ayah_key);
            if (!dst) continue;
            similarPairs.push({
              id: `qul-sim-${verseKey.replace(':', '-')}-${String(match.matched_ayah_key).replace(':', '-')}`,
              verseKey,
              surahNumber: src.surah,
              ayahNumber: src.ayah,
              matchedAyahKey: String(match.matched_ayah_key),
              matchedSurahNumber: dst.surah,
              matchedAyahNumber: dst.ayah,
              matchedWordsCount: Math.max(0, Number(match.matched_words_count ?? 0)),
              coverage: Math.min(100, Math.max(0, Number(match.coverage ?? 0))),
              score: Math.min(100, Math.max(0, Number(match.score ?? 0))),
              matchWords: Array.isArray(match.match_words) ? match.match_words : [],
              sourceDatasetKey: key
            });
          }
        }
      }

      if (resourcePath.startsWith('mutashabihat/') && license.status === 'approved' && filesByName.has('phrases.json')) {
        const phrases = filesByName.get('phrases.json');
        for (const [phraseKey, data] of Object.entries(phrases)) {
          if (!data || typeof data !== 'object') continue;
          const srcKey = String(data.source?.key ?? '1:1');
          mutashabihatPhrases.push({
            id: `qul-mut-${phraseKey}`,
            phraseKey: String(phraseKey),
            sourceVerseKey: srcKey,
            wordFrom: Math.max(1, Number(data.source?.from ?? 1)),
            wordTo: Math.max(1, Number(data.source?.to ?? 1)),
            surahsCount: Math.max(1, Number(data.surahs ?? 1)),
            ayahsCount: Math.max(1, Number(data.ayahs ?? 1)),
            occurrencesCount: Math.max(1, Number(data.count ?? 1)),
            ayahRanges: data.ayah && typeof data.ayah === 'object' ? data.ayah : {},
            sourceDatasetKey: key
          });
        }
      }

      const divisionMatch = resourcePath.match(/quran-metadata-(juz|hizb|manzil|rub|ruku|sajda)\.json\.zip$/i);
      if (divisionMatch && license.status === 'approved' && filesByName.size === 1) {
        const divType = divisionMatch[1].toLowerCase();
        const obj = [...filesByName.values()][0];
        for (const [entryKey, row] of Object.entries(obj)) {
          if (!row || typeof row !== 'object') continue;
          const divNum = Number(
            row[`${divType}_number`] ?? row.sajdah_number ?? entryKey
          );
          if (!Number.isInteger(divNum) || divNum < 1) continue;
          const firstKey = String(row.first_verse_key ?? row.verse_key ?? '1:1');
          const lastKey = String(row.last_verse_key ?? row.verse_key ?? firstKey);
          divisions.push({
            id: `qul-div-${divType}-${divNum}`,
            divisionType: divType,
            divisionNumber: divNum,
            surahRukuNumber: row.surah_ruku_number == null ? null : Number(row.surah_ruku_number),
            sajdahType: row.sajdah_type === 'required' || row.sajdah_type === 'optional' ? row.sajdah_type : null,
            versesCount: Number(row.verses_count ?? (divType === 'sajda' ? 1 : 0)),
            firstVerseKey: firstKey,
            lastVerseKey: lastKey,
            verseMapping: row.verse_mapping && typeof row.verse_mapping === 'object' ? row.verse_mapping : {},
            sourceDatasetKey: key
          });
        }
      }

      const normalized = normalizeRecords(resourcePath, key, rawEntries);
      datasets.push({
        key,
        resourcePath,
        sourceUrl: sourceUrlFor(resourcePath),
        license,
        sourceSha256: sha256(archive),
        recordCount: normalized.length,
        records: license.status === 'approved' ? normalized : [],
        filesCount: jsonFiles.length || 1,
        looseOnDisk: looseArchives.has(resourcePath),
        sqliteSiblingPath,
        sqliteSiblingSha256
      });
    }

    return {
      bundleSha256,
      bundleBytes: bundleBytes.length,
      looseArchivesCount: looseArchives.size,
      datasets,
      topics,
      similarPairs,
      mutashabihatPhrases,
      divisions
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function ensureSqliteSchema(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS qke_qul_datasets (
      dataset_key TEXT PRIMARY KEY,
      resource_path TEXT NOT NULL,
      source_url TEXT NOT NULL,
      license_label TEXT NOT NULL,
      license_url TEXT,
      license_status TEXT NOT NULL CHECK (license_status IN ('approved','review_required','permission_required')),
      imported INTEGER NOT NULL DEFAULT 0 CHECK (imported IN (0, 1)),
      record_count INTEGER NOT NULL DEFAULT 0 CHECK (record_count >= 0),
      source_sha256 TEXT NOT NULL,
      metadata TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      imported_at TEXT
    );

    CREATE TABLE IF NOT EXISTS qke_qul_records (
      dataset_key TEXT NOT NULL REFERENCES qke_qul_datasets(dataset_key) ON DELETE RESTRICT,
      record_key TEXT NOT NULL,
      record_kind TEXT NOT NULL,
      edition_key TEXT,
      surah_number INTEGER,
      ayah_number INTEGER,
      word_position INTEGER,
      text_original TEXT,
      text_search TEXT,
      parent_key TEXT,
      payload TEXT NOT NULL,
      PRIMARY KEY (dataset_key, record_key)
    );

    CREATE TABLE IF NOT EXISTS qke_topics (
      id TEXT PRIMARY KEY,
      topic_id INTEGER UNIQUE,
      name_en TEXT NOT NULL,
      name_ar TEXT,
      parent_id INTEGER,
      thematic_parent_id INTEGER,
      ontology_parent_id INTEGER,
      description_clean TEXT,
      wiki_link TEXT,
      is_thematic INTEGER NOT NULL DEFAULT 0 CHECK (is_thematic IN (0, 1)),
      is_ontology INTEGER NOT NULL DEFAULT 0 CHECK (is_ontology IN (0, 1)),
      ayahs_json TEXT NOT NULL DEFAULT '[]',
      related_topics_json TEXT NOT NULL DEFAULT '[]',
      source_dataset_key TEXT,
      status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
      updated_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS qke_similar_ayahs (
      id TEXT PRIMARY KEY,
      verse_key TEXT NOT NULL,
      surah_number INTEGER NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
      ayah_number INTEGER NOT NULL CHECK (ayah_number >= 1),
      matched_ayah_key TEXT NOT NULL,
      matched_surah_number INTEGER NOT NULL CHECK (matched_surah_number BETWEEN 1 AND 114),
      matched_ayah_number INTEGER NOT NULL CHECK (matched_ayah_number >= 1),
      matched_words_count INTEGER NOT NULL DEFAULT 0,
      coverage INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0,
      match_words_json TEXT NOT NULL DEFAULT '[]',
      source_dataset_key TEXT,
      status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (verse_key, matched_ayah_key)
    );

    CREATE TABLE IF NOT EXISTS qke_mutashabihat_phrases (
      id TEXT PRIMARY KEY,
      phrase_key TEXT NOT NULL UNIQUE,
      source_verse_key TEXT NOT NULL,
      word_from INTEGER NOT NULL DEFAULT 1,
      word_to INTEGER NOT NULL DEFAULT 1,
      surahs_count INTEGER NOT NULL DEFAULT 1,
      ayahs_count INTEGER NOT NULL DEFAULT 1,
      occurrences_count INTEGER NOT NULL DEFAULT 1,
      ayah_ranges_json TEXT NOT NULL DEFAULT '{}',
      label_ar TEXT,
      notes TEXT,
      source_dataset_key TEXT,
      status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS qke_quran_divisions (
      id TEXT PRIMARY KEY,
      division_type TEXT NOT NULL CHECK (division_type IN ('juz','hizb','manzil','rub','ruku','sajda')),
      division_number INTEGER NOT NULL CHECK (division_number >= 1),
      surah_ruku_number INTEGER,
      sajdah_type TEXT CHECK (sajdah_type IS NULL OR sajdah_type IN ('optional','required')),
      verses_count INTEGER NOT NULL DEFAULT 0,
      first_verse_key TEXT NOT NULL,
      last_verse_key TEXT NOT NULL,
      verse_mapping_json TEXT NOT NULL DEFAULT '{}',
      notes TEXT,
      source_dataset_key TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (division_type, division_number)
    );

    CREATE TABLE IF NOT EXISTS qke_curated_themes (
      id TEXT PRIMARY KEY,
      theme_text TEXT NOT NULL,
      surah_number INTEGER NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
      ayah_from INTEGER NOT NULL CHECK (ayah_from >= 1),
      ayah_to INTEGER NOT NULL CHECK (ayah_to >= ayah_from),
      keywords TEXT NOT NULL DEFAULT '',
      total_ayahs INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      source_dataset_key TEXT,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_qul_records_verse ON qke_qul_records(dataset_key, record_kind, surah_number, ayah_number);
    CREATE INDEX IF NOT EXISTS idx_qul_records_word ON qke_qul_records(dataset_key, record_kind, surah_number, ayah_number, word_position);
    CREATE INDEX IF NOT EXISTS idx_qke_topics_status ON qke_topics(status, name_en);
    CREATE INDEX IF NOT EXISTS idx_qke_similar_verse ON qke_similar_ayahs(surah_number, ayah_number, score DESC);
    CREATE INDEX IF NOT EXISTS idx_qke_mutashabihat_source ON qke_mutashabihat_phrases(source_verse_key, occurrences_count DESC);
    CREATE INDEX IF NOT EXISTS idx_qke_divisions_type ON qke_quran_divisions(division_type, division_number);
    CREATE INDEX IF NOT EXISTS idx_qke_curated_themes_surah ON qke_curated_themes(surah_number, ayah_from);

    CREATE TABLE IF NOT EXISTS sources (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      source_url TEXT,
      license_identifier TEXT,
      license_url TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS import_batches (
      id TEXT PRIMARY KEY,
      source_id TEXT,
      source_filename TEXT,
      source_sha256 TEXT,
      importer_version TEXT,
      status TEXT NOT NULL,
      report TEXT NOT NULL DEFAULT '{}',
      created_at TEXT,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS quran_verses (
      id TEXT PRIMARY KEY,
      surah_number INTEGER NOT NULL,
      ayah_number INTEGER NOT NULL,
      text_original TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS qke_search_verse_documents (
      import_batch_id TEXT NOT NULL,
      source_record_key TEXT NOT NULL,
      surah_number INTEGER NOT NULL,
      ayah_number INTEGER NOT NULL,
      text_original TEXT NOT NULL,
      normalized_text TEXT NOT NULL,
      PRIMARY KEY (import_batch_id, source_record_key)
    );

    CREATE TABLE IF NOT EXISTS quran_word_occurrences (
      id TEXT PRIMARY KEY,
      import_batch_id TEXT,
      source_record_key TEXT,
      verse_id TEXT REFERENCES quran_verses(id),
      position INTEGER NOT NULL,
      source_text TEXT NOT NULL,
      canonical_occurrence_key TEXT
    );

    CREATE TABLE IF NOT EXISTS qke_search_word_documents (
      import_batch_id TEXT NOT NULL,
      source_record_key TEXT NOT NULL,
      surah_number INTEGER NOT NULL,
      ayah_number INTEGER NOT NULL,
      word_position INTEGER NOT NULL,
      text_original TEXT NOT NULL,
      normalized_text TEXT NOT NULL,
      PRIMARY KEY (import_batch_id, source_record_key)
    );

    CREATE TABLE IF NOT EXISTS roots (
      id TEXT PRIMARY KEY,
      root_text TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS lemmas (
      id TEXT PRIMARY KEY,
      lemma_text TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS qke_morphology_source_datasets (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
      dataset_key TEXT NOT NULL UNIQUE,
      dataset_version TEXT NOT NULL,
      license_status TEXT NOT NULL DEFAULT 'pending' CHECK (license_status IN ('pending', 'approved', 'restricted', 'rejected')),
      commercial_use_allowed INTEGER NOT NULL DEFAULT 0 CHECK (commercial_use_allowed IN (0, 1)),
      redistribution_allowed INTEGER NOT NULL DEFAULT 0 CHECK (redistribution_allowed IN (0, 1)),
      license_reviewed_at TEXT,
      license_reviewed_by TEXT,
      license_reviewed_by_user_id TEXT,
      license_review_note TEXT,
      license_review_rationale TEXT,
      terms_url TEXT,
      terms_snapshot TEXT,
      file_sha256 TEXT,
      metadata TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS word_analyses (
      id TEXT PRIMARY KEY,
      word_occurrence_id TEXT NOT NULL REFERENCES quran_word_occurrences(id) ON DELETE CASCADE,
      lemma_id TEXT REFERENCES lemmas(id),
      root_id TEXT REFERENCES roots(id),
      part_of_speech TEXT,
      features TEXT,
      review_status TEXT NOT NULL DEFAULT 'unreviewed' CHECK (review_status IN ('unreviewed', 'suggested', 'reviewed', 'rejected')),
      source_claim_id TEXT,
      source_dataset_id TEXT REFERENCES qke_morphology_source_datasets(id),
      source_record_key TEXT,
      source_analysis_key TEXT,
      source_version TEXT,
      confidence REAL,
      analysis_payload_sha256 TEXT,
      reviewed_at TEXT,
      reviewed_by TEXT,
      review_rationale TEXT
    );
  `);
}

function seedCanonicalCorpusSqlite(db, now, bundleSha256) {
  const existingVerses = Number(db.prepare('SELECT COUNT(*) AS c FROM quran_verses').get()?.c ?? 0);
  const existingWords = Number(db.prepare('SELECT COUNT(*) AS c FROM quran_word_occurrences').get()?.c ?? 0);
  const existingVerseDocs = Number(db.prepare('SELECT COUNT(*) AS c FROM qke_search_verse_documents').get()?.c ?? 0);
  const existingWordDocs = Number(db.prepare('SELECT COUNT(*) AS c FROM qke_search_word_documents').get()?.c ?? 0);
  if (existingVerses >= 6236 && existingWords >= 83668 && existingVerseDocs >= 6236 && existingWordDocs >= 83668) {
    return { verses: existingVerses, words: existingWords, skipped: true };
  }

  db.prepare(`
    INSERT OR IGNORE INTO sources (id, title, source_url, license_identifier, license_url, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    CANONICAL_SOURCE_ID,
    'QUL Unified Resource Bundle (Tanzil Uthmani & Uthmani Simple)',
    'https://qul.tarteel.ai/',
    'CC BY 3.0 + Tanzil Terms / CC BY 4.0',
    'https://tanzil.net/docs/text_license',
    now
  );

  db.prepare(`
    INSERT OR IGNORE INTO import_batches (
      id, source_id, source_filename, source_sha256, importer_version, status, report, created_at, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    CANONICAL_BATCH_ID,
    CANONICAL_SOURCE_ID,
    'resources/qul-bundle.zip',
    bundleSha256,
    'qke-qul-merge-0.2.0',
    'completed',
    JSON.stringify({ source: 'QUL', verses: 6236, words: 83668 }),
    now,
    now
  );

  const uthmaniVerseRows = db.prepare(`
    SELECT r.record_key, r.surah_number, r.ayah_number, r.text_original
    FROM qke_qul_records r
    JOIN qke_qul_datasets d ON d.dataset_key = r.dataset_key
    WHERE d.resource_path = 'quran-script/uthmani-ayah-by-ayah/uthmani.json.zip'
      AND d.imported = 1 AND r.record_kind = 'verse_text'
    ORDER BY r.surah_number, r.ayah_number
  `).all();

  const simpleVerseRows = db.prepare(`
    SELECT r.surah_number, r.ayah_number, r.text_search
    FROM qke_qul_records r
    JOIN qke_qul_datasets d ON d.dataset_key = r.dataset_key
    WHERE d.resource_path = 'quran-script/uthmani-simple-ayah-by-ayah/uthmani-simple.json.zip'
      AND d.imported = 1 AND r.record_kind = 'verse_text'
  `).all();

  const simpleVerseMap = new Map();
  for (const row of simpleVerseRows) {
    simpleVerseMap.set(`${row.surah_number}:${row.ayah_number}`, row.text_search ?? '');
  }

  const insertVerse = db.prepare(`
    INSERT OR IGNORE INTO quran_verses (id, surah_number, ayah_number, text_original)
    VALUES (?, ?, ?, ?)
  `);
  const insertSearchVerse = db.prepare(`
    INSERT OR IGNORE INTO qke_search_verse_documents (
      import_batch_id, source_record_key, surah_number, ayah_number, text_original, normalized_text
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);

  const verseIdMap = new Map();
  for (const row of uthmaniVerseRows) {
    const loc = `${row.surah_number}:${row.ayah_number}`;
    const vid = deterministicUuid(`qke:verse:${loc}`);
    verseIdMap.set(loc, vid);
    const textOriginal = row.text_original ?? '';
    const simpleText = simpleVerseMap.get(loc) || textOriginal;
    const norm = normalizeArabic(simpleText, { normalizeAlef: true, normalizeYa: true, joinVocativeYa: false }) || simpleText;
    insertVerse.run(vid, row.surah_number, row.ayah_number, textOriginal);
    insertSearchVerse.run(CANONICAL_BATCH_ID, loc, row.surah_number, row.ayah_number, textOriginal, norm);
  }

  const uthmaniWordRows = db.prepare(`
    SELECT r.record_key, r.surah_number, r.ayah_number, r.word_position, r.text_original
    FROM qke_qul_records r
    JOIN qke_qul_datasets d ON d.dataset_key = r.dataset_key
    WHERE d.resource_path = 'quran-script/uthmani-word-by-word/uthmani.json.zip'
      AND d.imported = 1 AND r.record_kind = 'word_text'
    ORDER BY r.surah_number, r.ayah_number, r.word_position
  `).all();

  const simpleWordRows = db.prepare(`
    SELECT r.surah_number, r.ayah_number, r.word_position, r.text_search
    FROM qke_qul_records r
    JOIN qke_qul_datasets d ON d.dataset_key = r.dataset_key
    WHERE d.resource_path = 'quran-script/uthmani-simple-word-by-word/uthmani-simple.json.zip'
      AND d.imported = 1 AND r.record_kind = 'word_text'
  `).all();

  const simpleWordMap = new Map();
  for (const row of simpleWordRows) {
    simpleWordMap.set(`${row.surah_number}:${row.ayah_number}:${row.word_position}`, row.text_search ?? '');
  }

  const insertWord = db.prepare(`
    INSERT OR IGNORE INTO quran_word_occurrences (
      id, import_batch_id, source_record_key, verse_id, position, source_text, canonical_occurrence_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSearchWord = db.prepare(`
    INSERT OR IGNORE INTO qke_search_word_documents (
      import_batch_id, source_record_key, surah_number, ayah_number, word_position, text_original, normalized_text
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const row of uthmaniWordRows) {
    const loc = `${row.surah_number}:${row.ayah_number}`;
    const wLoc = `${loc}:${row.word_position}`;
    const vid = verseIdMap.get(loc);
    if (!vid) continue;
    const wid = deterministicUuid(`qke:word:${wLoc}`);
    const textOriginal = row.text_original ?? '';
    const simpleText = simpleWordMap.get(wLoc) || textOriginal;
    const norm = normalizeArabic(simpleText, { normalizeAlef: true, normalizeYa: true, joinVocativeYa: false }) || simpleText;
    insertWord.run(wid, CANONICAL_BATCH_ID, wLoc, vid, row.word_position, textOriginal, wLoc);
    insertSearchWord.run(CANONICAL_BATCH_ID, wLoc, row.surah_number, row.ayah_number, row.word_position, textOriginal, norm);
  }

  return {
    verses: Number(db.prepare('SELECT COUNT(*) AS c FROM quran_verses').get()?.c ?? 0),
    words: Number(db.prepare('SELECT COUNT(*) AS c FROM quran_word_occurrences').get()?.c ?? 0),
    skipped: false
  };
}

export function seedMorphologySqlite(db, resourcesRoot = RESOURCES_DIR) {
  const existingRoots = Number(db.prepare('SELECT COUNT(*) AS c FROM roots').get()?.c ?? 0);
  if (existingRoots >= 1000) return { skipped: true, roots: existingRoots };

  const wordRootZip = path.join(resourcesRoot, 'morphology', 'quran-word-roots', 'word-root.db.zip');
  const wordLemmaZip = path.join(resourcesRoot, 'morphology', 'word-lemma', 'word-lemma.db.zip');
  if (!fs.existsSync(wordRootZip) || !fs.existsSync(wordLemmaZip)) {
    return { skipped: true, reason: 'archives_missing' };
  }

  const builtin = process.getBuiltinModule?.('node:sqlite');
  if (!builtin?.DatabaseSync) return { skipped: true, reason: 'sqlite_missing' };

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-morph-'));
  try {
    const rootEntries = unzipEntries(fs.readFileSync(wordRootZip));
    const lemmaEntries = unzipEntries(fs.readFileSync(wordLemmaZip));

    const rootBytes = rootEntries.get('word-root.db');
    const lemmaBytes = lemmaEntries.get('word-lemma.db');
    if (!rootBytes || !lemmaBytes) return { skipped: true, reason: 'inner_db_missing' };

    const rootDbFile = path.join(tempDir, 'word-root.db');
    const lemmaDbFile = path.join(tempDir, 'word-lemma.db');
    fs.writeFileSync(rootDbFile, rootBytes);
    fs.writeFileSync(lemmaDbFile, lemmaBytes);

    const rootDb = new builtin.DatabaseSync(rootDbFile, { readOnly: true });
    const lemmaDb = new builtin.DatabaseSync(lemmaDbFile, { readOnly: true });

    const roots = rootDb.prepare('SELECT id, arabic_trilateral FROM roots').all();
    const insertRoot = db.prepare('INSERT OR IGNORE INTO roots (id, root_text) VALUES (?, ?)');
    const rootIdMap = new Map();
    for (const r of roots) {
      const clean = r.arabic_trilateral.replace(/\s+/g, '');
      const id = 'qul-root-' + r.id;
      insertRoot.run(id, clean);
      rootIdMap.set(r.id, id);
    }

    const lemmas = lemmaDb.prepare('SELECT id, text_clean, text FROM lemmas').all();
    const insertLemma = db.prepare('INSERT OR IGNORE INTO lemmas (id, lemma_text) VALUES (?, ?)');
    const lemmaIdMap = new Map();
    const seenText = new Map();
    for (const l of lemmas) {
      const text = l.text_clean || l.text || 'lemma-' + l.id;
      if (seenText.has(text)) {
        lemmaIdMap.set(l.id, seenText.get(text));
      } else {
        const id = 'qul-lemma-' + l.id;
        insertLemma.run(id, text);
        seenText.set(text, id);
        lemmaIdMap.set(l.id, id);
      }
    }

    const occs = db.prepare('SELECT id, canonical_occurrence_key FROM quran_word_occurrences').all();
    const occMap = new Map();
    for (const o of occs) {
      occMap.set(o.canonical_occurrence_key, o.id);
    }

    const rootWords = rootDb.prepare('SELECT root_id, word_location FROM root_words').all();
    const locToRoot = new Map();
    for (const rw of rootWords) {
      const rid = rootIdMap.get(rw.root_id);
      if (rid) locToRoot.set(rw.word_location, rid);
    }

    const lemmaWords = lemmaDb.prepare('SELECT lemma_id, word_location FROM lemma_words').all();
    const locToLemma = new Map();
    for (const lw of lemmaWords) {
      const lid = lemmaIdMap.get(lw.lemma_id);
      if (lid) locToLemma.set(lw.word_location, lid);
    }

    const insertAnalysis = db.prepare(`
      INSERT OR REPLACE INTO word_analyses (
        id, word_occurrence_id, lemma_id, root_id, part_of_speech, review_status, source_record_key
      ) VALUES (?, ?, ?, ?, ?, 'reviewed', ?)
    `);

    for (const [key, occId] of occMap.entries()) {
      const rootId = locToRoot.get(key) || null;
      const lemmaId = locToLemma.get(key) || null;
      if (rootId || lemmaId) {
        insertAnalysis.run('wa-' + key.replaceAll(':', '-'), occId, lemmaId, rootId, rootId ? 'اسم / فعل' : 'حرف', key);
      }
    }

    rootDb.close();
    lemmaDb.close();
    return {
      roots: Number(db.prepare('SELECT COUNT(*) AS c FROM roots').get()?.c ?? 0),
      lemmas: Number(db.prepare('SELECT COUNT(*) AS c FROM lemmas').get()?.c ?? 0),
      wordAnalyses: Number(db.prepare('SELECT COUNT(*) AS c FROM word_analyses').get()?.c ?? 0),
      skipped: false
    };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

export function mergeQulSqlite(sqlitePath, bundlePath = DEFAULT_BUNDLE, opts = {}) {
  const builtin = process.getBuiltinModule?.('node:sqlite');
  if (!builtin?.DatabaseSync) {
    throw new Error('Built-in node:sqlite module is unavailable. Node.js 22+ is required.');
  }

  fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });
  const db = new builtin.DatabaseSync(sqlitePath);
  const now = new Date().toISOString();

  try {
    const resourcesRoot = path.dirname(bundlePath || DEFAULT_BUNDLE);
    ensureSqliteSchema(db);
    if (!opts.force && fs.existsSync(bundlePath)) {
      const existingDatasets = Number(db.prepare('SELECT COUNT(*) AS c FROM qke_qul_datasets').get()?.c ?? 0);
      const existingTopics = Number(db.prepare('SELECT COUNT(*) AS c FROM qke_topics').get()?.c ?? 0);
      const existingRecords = Number(db.prepare('SELECT COUNT(*) AS c FROM qke_qul_records').get()?.c ?? 0);
      const existingCanonicalVerses = Number(db.prepare('SELECT COUNT(*) AS c FROM quran_verses').get()?.c ?? 0);
      const existingCanonicalWords = Number(db.prepare('SELECT COUNT(*) AS c FROM quran_word_occurrences').get()?.c ?? 0);
      if (
        existingDatasets >= 24 &&
        existingTopics > 0 &&
        existingRecords >= 280000 &&
        existingCanonicalVerses >= 6236 &&
        existingCanonicalWords >= 83668
      ) {
        const bundleSha256 = sha256(fs.readFileSync(bundlePath));
        const sampleMeta = db.prepare('SELECT metadata FROM qke_qul_datasets LIMIT 1').get();
        const parsedMeta = safeJsonParse(sampleMeta?.metadata, {});
        if (parsedMeta?.bundleSha256 === bundleSha256) {
          return {
            driver: 'sqlite',
            sqlitePath,
            bundleSha256,
            skippedAlreadyMerged: true,
            totals: {
              datasets: existingDatasets,
              qulRecords: existingRecords,
              topics: existingTopics,
              similarAyahs: Number(db.prepare('SELECT COUNT(*) AS c FROM qke_similar_ayahs').get().c),
              mutashabihat: Number(db.prepare('SELECT COUNT(*) AS c FROM qke_mutashabihat_phrases').get().c),
              divisions: Number(db.prepare('SELECT COUNT(*) AS c FROM qke_quran_divisions').get().c),
              curatedThemes: Number(db.prepare('SELECT COUNT(*) AS c FROM qke_curated_themes').get().c),
              canonicalVerses: existingCanonicalVerses,
              canonicalWords: existingCanonicalWords
            }
          };
        }
      }
    }
    const data = loadQulBundle(bundlePath);

    const upsertDataset = db.prepare(`
      INSERT INTO qke_qul_datasets (
        dataset_key, resource_path, source_url, license_label, license_url,
        license_status, imported, record_count, source_sha256, metadata, created_at, imported_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(dataset_key) DO UPDATE SET
        source_url = excluded.source_url,
        license_label = excluded.license_label,
        license_url = excluded.license_url,
        license_status = excluded.license_status,
        imported = excluded.imported,
        record_count = excluded.record_count,
        metadata = excluded.metadata,
        imported_at = COALESCE(qke_qul_datasets.imported_at, excluded.imported_at)
    `);

    const insertRecord = db.prepare(`
      INSERT OR IGNORE INTO qke_qul_records (
        dataset_key, record_key, record_kind, edition_key, surah_number, ayah_number,
        word_position, text_original, text_search, parent_key, payload
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertTopic = db.prepare(`
      INSERT INTO qke_topics (
        id, topic_id, name_en, name_ar, parent_id, thematic_parent_id, ontology_parent_id,
        description_clean, wiki_link, is_thematic, is_ontology, ayahs_json, related_topics_json,
        source_dataset_key, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        wiki_link = COALESCE(excluded.wiki_link, qke_topics.wiki_link),
        ayahs_json = CASE WHEN qke_topics.updated_by IS NULL THEN excluded.ayahs_json ELSE qke_topics.ayahs_json END,
        related_topics_json = CASE WHEN qke_topics.updated_by IS NULL THEN excluded.related_topics_json ELSE qke_topics.related_topics_json END,
        description_clean = CASE WHEN qke_topics.updated_by IS NULL THEN excluded.description_clean ELSE qke_topics.description_clean END
    `);

    const insertSimilar = db.prepare(`
      INSERT OR IGNORE INTO qke_similar_ayahs (
        id, verse_key, surah_number, ayah_number, matched_ayah_key, matched_surah_number,
        matched_ayah_number, matched_words_count, coverage, score, match_words_json,
        source_dataset_key, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)
    `);

    const insertMutashabihat = db.prepare(`
      INSERT OR IGNORE INTO qke_mutashabihat_phrases (
        id, phrase_key, source_verse_key, word_from, word_to, surahs_count, ayahs_count,
        occurrences_count, ayah_ranges_json, source_dataset_key, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)
    `);

    const insertDivision = db.prepare(`
      INSERT OR IGNORE INTO qke_quran_divisions (
        id, division_type, division_number, surah_ruku_number, sajdah_type, verses_count,
        first_verse_key, last_verse_key, verse_mapping_json, source_dataset_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const importedDatasets = [];
    const heldDatasets = [];
    let qulRecordsInserted = 0;
    let topicsInserted = 0;
    let similarInserted = 0;
    let mutashabihatInserted = 0;
    let divisionsInserted = 0;

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const ds of data.datasets) {
        const isApproved = ds.license.status === 'approved';
        const attribution = ds.resourcePath.includes('/uthmani-')
          ? 'Tanzil Quran Text. Copyright (C) 2007-2021 Tanzil Project. CC BY 3.0. Source: https://tanzil.net.'
          : null;

        upsertDataset.run(
          ds.key,
          ds.resourcePath,
          ds.sourceUrl,
          ds.license.label,
          ds.license.url,
          ds.license.status,
          isApproved ? 1 : 0,
          ds.recordCount,
          ds.sourceSha256,
          JSON.stringify({
            bundleSha256: data.bundleSha256,
            bundleBytes: data.bundleBytes,
            innerFilesCount: ds.filesCount,
            looseOnDisk: ds.looseOnDisk,
            sqliteSiblingPath: ds.sqliteSiblingPath,
            sqliteSiblingSha256: ds.sqliteSiblingSha256,
            requiredAttribution: attribution
          }),
          now,
          isApproved ? now : null
        );

        if (!isApproved) {
          heldDatasets.push({ key: ds.key, status: ds.license.status, records: ds.recordCount });
          continue;
        }

        // Skip duplicating digital-khatt-v2 word-by-word (83k rows) only? No, keep all approved complete!
        for (const rec of ds.records) {
          const res = insertRecord.run(
            rec.dataset_key,
            rec.record_key,
            rec.record_kind,
            rec.edition_key,
            rec.surah_number,
            rec.ayah_number,
            rec.word_position,
            rec.text_original,
            rec.text_search,
            rec.parent_key,
            JSON.stringify(rec.payload)
          );
          qulRecordsInserted += Number(res.changes ?? 0);
        }
        importedDatasets.push({ key: ds.key, records: ds.recordCount });
      }

      for (const t of data.topics) {
        const res = insertTopic.run(
          t.id,
          t.topicId,
          t.nameEn,
          t.nameAr,
          t.parentId,
          t.thematicParentId,
          t.ontologyParentId,
          t.descriptionClean,
          t.wikiLink,
          t.isThematic ? 1 : 0,
          t.isOntology ? 1 : 0,
          JSON.stringify(t.ayahs),
          JSON.stringify(t.relatedTopics),
          t.sourceDatasetKey,
          now,
          now
        );
        topicsInserted += Number(res.changes ?? 0);
      }

      for (const s of data.similarPairs) {
        const res = insertSimilar.run(
          s.id,
          s.verseKey,
          s.surahNumber,
          s.ayahNumber,
          s.matchedAyahKey,
          s.matchedSurahNumber,
          s.matchedAyahNumber,
          s.matchedWordsCount,
          s.coverage,
          s.score,
          JSON.stringify(s.matchWords),
          s.sourceDatasetKey,
          now,
          now
        );
        similarInserted += Number(res.changes ?? 0);
      }

      for (const m of data.mutashabihatPhrases) {
        const res = insertMutashabihat.run(
          m.id,
          m.phraseKey,
          m.sourceVerseKey,
          m.wordFrom,
          m.wordTo,
          m.surahsCount,
          m.ayahsCount,
          m.occurrencesCount,
          JSON.stringify(m.ayahRanges),
          m.sourceDatasetKey,
          now,
          now
        );
        mutashabihatInserted += Number(res.changes ?? 0);
      }

      for (const d of data.divisions) {
        const res = insertDivision.run(
          d.id,
          d.divisionType,
          d.divisionNumber,
          d.surahRukuNumber,
          d.sajdahType,
          d.versesCount,
          d.firstVerseKey,
          d.lastVerseKey,
          JSON.stringify(d.verseMapping),
          d.sourceDatasetKey,
          now,
          now
        );
        divisionsInserted += Number(res.changes ?? 0);
      }

      const canonicalProjection = seedCanonicalCorpusSqlite(db, now, data.bundleSha256);

      db.exec('COMMIT');

      return {
        driver: 'sqlite',
        sqlitePath,
        bundleSha256: data.bundleSha256,
        looseArchivesCount: data.looseArchivesCount,
        importedDatasetsCount: importedDatasets.length,
        heldDatasetsCount: heldDatasets.length,
        heldDatasets,
        qulRecordsInserted,
        canonicalProjection,
        totals: {
          datasets: db.prepare('SELECT COUNT(*) AS c FROM qke_qul_datasets').get().c,
          qulRecords: db.prepare('SELECT COUNT(*) AS c FROM qke_qul_records').get().c,
          topics: db.prepare('SELECT COUNT(*) AS c FROM qke_topics').get().c,
          similarAyahs: db.prepare('SELECT COUNT(*) AS c FROM qke_similar_ayahs').get().c,
          mutashabihat: db.prepare('SELECT COUNT(*) AS c FROM qke_mutashabihat_phrases').get().c,
          divisions: db.prepare('SELECT COUNT(*) AS c FROM qke_quran_divisions').get().c,
          curatedThemes: db.prepare('SELECT COUNT(*) AS c FROM qke_curated_themes').get().c,
          canonicalVerses: canonicalProjection.verses,
          canonicalWords: canonicalProjection.words
        },
        insertedNow: {
          qulRecords: qulRecordsInserted,
          topics: topicsInserted,
          similarAyahs: similarInserted,
          mutashabihat: mutashabihatInserted,
          divisions: divisionsInserted
        }
      };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } finally {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore if database is busy or not in WAL mode
    }
    db.close();
  }
}

export async function mergeQulPostgres(databaseUrl, bundlePath = DEFAULT_BUNDLE) {
  if (!databaseUrl) throw new Error('DATABASE_URL is required for PostgreSQL merge.');
  const { default: pg } = await import(/* webpackIgnore: true */ 'pg');
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 2,
    application_name: 'qke-qul-merger'
  });

  try {
    const data = loadQulBundle(bundlePath);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('qke:qul-merge-curated-v1'))");

      for (const ds of data.datasets) {
        const isApproved = ds.license.status === 'approved';
        await client.query(
          `INSERT INTO qke_qul_datasets (
            dataset_key, resource_path, source_url, license_label, license_url,
            license_status, imported, record_count, source_sha256, metadata, imported_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,CASE WHEN $7 THEN now() ELSE NULL END)
          ON CONFLICT (dataset_key) DO UPDATE SET
            source_url=EXCLUDED.source_url, license_label=EXCLUDED.license_label,
            license_url=EXCLUDED.license_url, license_status=EXCLUDED.license_status,
            imported=EXCLUDED.imported, record_count=EXCLUDED.record_count,
            metadata=EXCLUDED.metadata, imported_at=COALESCE(qke_qul_datasets.imported_at, EXCLUDED.imported_at)`,
          [
            ds.key, ds.resourcePath, ds.sourceUrl, ds.license.label, ds.license.url,
            ds.license.status, isApproved, ds.recordCount, ds.sourceSha256,
            JSON.stringify({ bundleSha256: data.bundleSha256, bundleBytes: data.bundleBytes })
          ]
        );
        if (!isApproved) continue;
        for (let i = 0; i < ds.records.length; i += 300) {
          const batch = ds.records.slice(i, i + 300);
          const vals = [];
          const tuples = batch.map((rec) => {
            const o = vals.length;
            vals.push(
              rec.dataset_key, rec.record_key, rec.record_kind, rec.edition_key,
              rec.surah_number, rec.ayah_number, rec.word_position, rec.text_original,
              rec.text_search, rec.parent_key, JSON.stringify(rec.payload)
            );
            return `($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6},$${o + 7},$${o + 8},$${o + 9},$${o + 10},$${o + 11})`;
          });
          await client.query(
            `INSERT INTO qke_qul_records (
              dataset_key,record_key,record_kind,edition_key,surah_number,ayah_number,
              word_position,text_original,text_search,parent_key,payload
            ) VALUES ${tuples.join(',')} ON CONFLICT (dataset_key,record_key) DO NOTHING`,
            vals
          );
        }
      }

      for (const t of data.topics) {
        await client.query(
          `INSERT INTO qke_topics (
            id,topic_id,name_en,name_ar,parent_id,thematic_parent_id,ontology_parent_id,
            description_clean,wiki_link,is_thematic,is_ontology,ayahs_json,related_topics_json,
            source_dataset_key,status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14,'published')
          ON CONFLICT (id) DO NOTHING`,
          [
            t.id, t.topicId, t.nameEn, t.nameAr, t.parentId, t.thematicParentId, t.ontologyParentId,
            t.descriptionClean, t.wikiLink, t.isThematic, t.isOntology,
            JSON.stringify(t.ayahs), JSON.stringify(t.relatedTopics), t.sourceDatasetKey
          ]
        );
      }

      for (const s of data.similarPairs) {
        await client.query(
          `INSERT INTO qke_similar_ayahs (
            id,verse_key,surah_number,ayah_number,matched_ayah_key,matched_surah_number,
            matched_ayah_number,matched_words_count,coverage,score,match_words_json,
            source_dataset_key,status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,'published')
          ON CONFLICT (id) DO NOTHING`,
          [
            s.id, s.verseKey, s.surahNumber, s.ayahNumber, s.matchedAyahKey, s.matchedSurahNumber,
            s.matchedAyahNumber, s.matchedWordsCount, s.coverage, s.score,
            JSON.stringify(s.matchWords), s.sourceDatasetKey
          ]
        );
      }

      for (const m of data.mutashabihatPhrases) {
        await client.query(
          `INSERT INTO qke_mutashabihat_phrases (
            id,phrase_key,source_verse_key,word_from,word_to,surahs_count,ayahs_count,
            occurrences_count,ayah_ranges_json,source_dataset_key,status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,'published')
          ON CONFLICT (id) DO NOTHING`,
          [
            m.id, m.phraseKey, m.sourceVerseKey, m.wordFrom, m.wordTo,
            m.surahsCount, m.ayahsCount, m.occurrencesCount,
            JSON.stringify(m.ayahRanges), m.sourceDatasetKey
          ]
        );
      }

      for (const d of data.divisions) {
        await client.query(
          `INSERT INTO qke_quran_divisions (
            id,division_type,division_number,surah_ruku_number,sajdah_type,verses_count,
            first_verse_key,last_verse_key,verse_mapping_json,source_dataset_key
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)
          ON CONFLICT (id) DO NOTHING`,
          [
            d.id, d.divisionType, d.divisionNumber, d.surahRukuNumber, d.sajdahType,
            d.versesCount, d.firstVerseKey, d.lastVerseKey, JSON.stringify(d.verseMapping),
            d.sourceDatasetKey
          ]
        );
      }

      await client.query('COMMIT');
      return { driver: 'postgres', bundleSha256: data.bundleSha256, topics: data.topics.length, similarAyahs: data.similarPairs.length, mutashabihat: data.mutashabihatPhrases.length, divisions: data.divisions.length };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

async function main() {
  const force = process.argv.includes('--force');
  const driver = resolveDbDriver(process.env);
  if (driver === 'postgres') {
    const res = await mergeQulPostgres((process.env.DATABASE_URL || '').trim());
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  const res = mergeQulSqlite(resolveSqlitePath(process.env), DEFAULT_BUNDLE, { force });
  console.log(JSON.stringify(res, null, 2));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main().catch((err) => {
    console.error('[qul-merge] Fatal error:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
