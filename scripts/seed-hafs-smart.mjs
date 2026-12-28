import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..');

export const EXPECTED_HAFS_SMART = Object.freeze({
  datasetKey: 'kfgqpc_hafs_smart_v8_display',
  xmlFilename: 'hafs_smart_v8.xml',
  xmlSha256: '3dca824c0db1a1782f7e28d3c1239e7307690781a300dc14c698195af68c501c',
  woff2Filename: 'hafssmart.8.woff2',
  woff2Sha256: '9c8e031ed7d97b144e97469fb02d1a7bebf72c1870414b133d276db2be6761b5',
  ttfFilename: 'hafssmart.8.ttf',
  ttfSha256: '18c5641d1a9433499660122eccc6388bf89b9c8b752e5957aff41a2bed2c976b',
  verseCount: 6236,
  surahCount: 114,
  pageCount: 604,
  juzCount: 30,
  licenseLabel: 'KFGQPC Hafs Smart v8 (Free non-commercial use/distribution, unmodified, ISBN 978-603-8187-46-3)'
});

const REQUIRED_FIELDS = [
  'id',
  'jozz',
  'sura_no',
  'sura_name_en',
  'sura_name_ar',
  'page',
  'line_start',
  'line_end',
  'aya_no',
  'aya_text',
  'aya_text_emlaey'
];

export function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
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
  if (fs.existsSync(rootDbPath)) return rootDbPath;
  return rootDbPath;
}

export function parseHafsSmartXml(xmlContent) {
  const rows = [];
  const rowRegex = /<ROW>([\s\S]*?)<\/ROW>/g;
  const fieldRegex = /<([a-z_]+)>([\s\S]*?)<\/\1>/g;

  let rowMatch;
  while ((rowMatch = rowRegex.exec(xmlContent)) !== null) {
    const block = rowMatch[1];
    const record = {};
    fieldRegex.lastIndex = 0;
    let fieldMatch;
    while ((fieldMatch = fieldRegex.exec(block)) !== null) {
      record[fieldMatch[1]] = fieldMatch[2];
    }

    for (const field of REQUIRED_FIELDS) {
      if (typeof record[field] !== 'string' || record[field].length === 0) {
        throw new Error(`Hafs Smart XML row #${rows.length + 1} is missing required field "${field}".`);
      }
    }

    rows.push({
      rowId: Number.parseInt(record.id, 10),
      jozz: Number.parseInt(record.jozz, 10),
      surahNumber: Number.parseInt(record.sura_no, 10),
      suraNameEn: record.sura_name_en.trim(),
      suraNameAr: record.sura_name_ar.trim(),
      page: Number.parseInt(record.page, 10),
      lineStart: Number.parseInt(record.line_start, 10),
      lineEnd: Number.parseInt(record.line_end, 10),
      ayahNumber: Number.parseInt(record.aya_no, 10),
      // Preserve PUA glyph codes and U+200F RLM verbatim for KFGQPC Hafs Smart rendering only.
      ayaText: record.aya_text,
      ayaTextEmlaey: record.aya_text_emlaey
    });
  }

  return rows;
}

export function validateHafsSmartRows(rows) {
  if (rows.length !== EXPECTED_HAFS_SMART.verseCount) {
    throw new Error(`Expected ${EXPECTED_HAFS_SMART.verseCount} Hafs Smart rows, found ${rows.length}.`);
  }

  const seenIds = new Set();
  const seenKeys = new Set();
  const surahs = new Set();
  const pages = new Set();
  const juzSet = new Set();

  for (const row of rows) {
    if (!Number.isInteger(row.rowId) || row.rowId < 1 || row.rowId > EXPECTED_HAFS_SMART.verseCount) {
      throw new Error(`Invalid row id: ${row.rowId}`);
    }
    if (seenIds.has(row.rowId)) {
      throw new Error(`Duplicate row id: ${row.rowId}`);
    }
    seenIds.add(row.rowId);

    const key = `${row.surahNumber}:${row.ayahNumber}`;
    if (seenKeys.has(key)) {
      throw new Error(`Duplicate verse key: ${key}`);
    }
    seenKeys.add(key);

    if (row.surahNumber < 1 || row.surahNumber > EXPECTED_HAFS_SMART.surahCount) {
      throw new Error(`Invalid surah number ${row.surahNumber} on row ${row.rowId}`);
    }
    if (row.ayahNumber < 1) {
      throw new Error(`Invalid ayah number ${row.ayahNumber} on row ${row.rowId}`);
    }
    if (row.page < 1 || row.page > EXPECTED_HAFS_SMART.pageCount) {
      throw new Error(`Invalid page ${row.page} on ${key}`);
    }
    if (row.jozz < 1 || row.jozz > EXPECTED_HAFS_SMART.juzCount) {
      throw new Error(`Invalid jozz ${row.jozz} on ${key}`);
    }
    if (row.lineStart < 1 || row.lineStart > 15 || row.lineEnd < row.lineStart || row.lineEnd > 15) {
      throw new Error(`Invalid line span ${row.lineStart}-${row.lineEnd} on ${key}`);
    }
    if (!row.suraNameAr || !row.suraNameEn || !row.ayaText || !row.ayaTextEmlaey) {
      throw new Error(`Empty text field on ${key}`);
    }

    surahs.add(row.surahNumber);
    pages.add(row.page);
    juzSet.add(row.jozz);
  }

  if (surahs.size !== EXPECTED_HAFS_SMART.surahCount) {
    throw new Error(`Expected ${EXPECTED_HAFS_SMART.surahCount} surahs, found ${surahs.size}.`);
  }
  if (pages.size !== EXPECTED_HAFS_SMART.pageCount) {
    throw new Error(`Expected ${EXPECTED_HAFS_SMART.pageCount} pages, found ${pages.size}.`);
  }
  if (juzSet.size !== EXPECTED_HAFS_SMART.juzCount) {
    throw new Error(`Expected ${EXPECTED_HAFS_SMART.juzCount} juz, found ${juzSet.size}.`);
  }

  return {
    verseCount: rows.length,
    surahCount: surahs.size,
    pageCount: pages.size,
    juzCount: juzSet.size
  };
}

export function loadAndVerifyHafsSmartResources(resourcesDir = path.join(REPO_ROOT, 'resources')) {
  const xmlPath = path.join(resourcesDir, EXPECTED_HAFS_SMART.xmlFilename);
  const woff2Path = path.join(resourcesDir, EXPECTED_HAFS_SMART.woff2Filename);
  const ttfPath = path.join(resourcesDir, EXPECTED_HAFS_SMART.ttfFilename);

  for (const [label, filePath] of [
    ['XML', xmlPath],
    ['WOFF2', woff2Path],
    ['TTF', ttfPath]
  ]) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing required KFGQPC Hafs Smart ${label} file: ${filePath}`);
    }
  }

  const xmlBuffer = fs.readFileSync(xmlPath);
  const xmlSha256 = sha256Buffer(xmlBuffer);
  const woff2Sha256 = sha256File(woff2Path);
  const ttfSha256 = sha256File(ttfPath);

  if (xmlSha256 !== EXPECTED_HAFS_SMART.xmlSha256) {
    throw new Error(`SHA-256 mismatch for ${EXPECTED_HAFS_SMART.xmlFilename}: expected ${EXPECTED_HAFS_SMART.xmlSha256}, got ${xmlSha256}`);
  }
  if (woff2Sha256 !== EXPECTED_HAFS_SMART.woff2Sha256) {
    throw new Error(`SHA-256 mismatch for ${EXPECTED_HAFS_SMART.woff2Filename}: expected ${EXPECTED_HAFS_SMART.woff2Sha256}, got ${woff2Sha256}`);
  }
  if (ttfSha256 !== EXPECTED_HAFS_SMART.ttfSha256) {
    throw new Error(`SHA-256 mismatch for ${EXPECTED_HAFS_SMART.ttfFilename}: expected ${EXPECTED_HAFS_SMART.ttfSha256}, got ${ttfSha256}`);
  }

  const rows = parseHafsSmartXml(xmlBuffer.toString('utf8'));
  const stats = validateHafsSmartRows(rows);

  return {
    xmlSha256,
    woff2Sha256,
    ttfSha256,
    rows,
    stats
  };
}

function ensureSqliteDisplaySchema(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS qke_mushaf_display_manifest (
      dataset_key TEXT PRIMARY KEY,
      source_filename TEXT NOT NULL,
      source_sha256 TEXT NOT NULL,
      woff2_sha256 TEXT NOT NULL,
      ttf_sha256 TEXT NOT NULL,
      verse_count INTEGER NOT NULL CHECK (verse_count = 6236),
      surah_count INTEGER NOT NULL CHECK (surah_count = 114),
      page_count INTEGER NOT NULL CHECK (page_count = 604),
      juz_count INTEGER NOT NULL CHECK (juz_count = 30),
      license_label TEXT NOT NULL,
      license_status TEXT NOT NULL DEFAULT 'approved_non_commercial_unmodified',
      seeded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS qke_mushaf_display_verses (
      surah_number INTEGER NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
      ayah_number INTEGER NOT NULL CHECK (ayah_number >= 1),
      row_id INTEGER NOT NULL UNIQUE CHECK (row_id BETWEEN 1 AND 6236),
      jozz INTEGER NOT NULL CHECK (jozz BETWEEN 1 AND 30),
      page INTEGER NOT NULL CHECK (page BETWEEN 1 AND 604),
      line_start INTEGER NOT NULL CHECK (line_start BETWEEN 1 AND 15),
      line_end INTEGER NOT NULL CHECK (line_end BETWEEN line_start AND 15),
      sura_name_ar TEXT NOT NULL,
      sura_name_en TEXT NOT NULL,
      aya_text TEXT NOT NULL,
      aya_text_emlaey TEXT NOT NULL,
      source_sha256 TEXT NOT NULL,
      PRIMARY KEY (surah_number, ayah_number)
    );

    CREATE INDEX IF NOT EXISTS idx_mushaf_display_page
      ON qke_mushaf_display_verses(page, line_start, surah_number, ayah_number);
    CREATE INDEX IF NOT EXISTS idx_mushaf_display_jozz
      ON qke_mushaf_display_verses(jozz, surah_number, ayah_number);
  `);
}

function isSqliteCorruptionError(err) {
  const msg = err instanceof Error ? err.message : String(err);
  return /malformed|corrupt|not a database/i.test(msg);
}

function removeSqliteFiles(sqlitePath) {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${sqlitePath}${suffix}`, { force: true });
    } catch {
      // ignore missing or busy files
    }
  }
}

export function seedHafsSmartSqlite(
  sqlitePath,
  resourcesDir = path.join(REPO_ROOT, 'resources'),
  attempt = 0
) {
  const builtin = process.getBuiltinModule?.('node:sqlite');
  if (!builtin?.DatabaseSync) {
    throw new Error('Built-in node:sqlite module is unavailable. Node.js 22+ is required.');
  }

  fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });
  let db;
  try {
    db = new builtin.DatabaseSync(sqlitePath);
  } catch (err) {
    if (attempt === 0 && isSqliteCorruptionError(err)) {
      console.warn(`[hafs-smart] Detected corrupted SQLite file at ${sqlitePath}; rebuilding cleanly.`);
      removeSqliteFiles(sqlitePath);
      return seedHafsSmartSqlite(sqlitePath, resourcesDir, 1);
    }
    throw err;
  }

  try {
    ensureSqliteDisplaySchema(db);

    const existing = db
      .prepare(
        `SELECT dataset_key, source_sha256, woff2_sha256, ttf_sha256, verse_count
         FROM qke_mushaf_display_manifest
         WHERE dataset_key = ?`
      )
      .get(EXPECTED_HAFS_SMART.datasetKey);

    if (existing) {
      const countsMatch =
        Number(existing.verse_count) === EXPECTED_HAFS_SMART.verseCount &&
        Number(db.prepare('SELECT COUNT(*) AS cnt FROM qke_mushaf_display_verses').get().cnt) ===
          EXPECTED_HAFS_SMART.verseCount;

      const hashesMatch =
        existing.source_sha256 === EXPECTED_HAFS_SMART.xmlSha256 &&
        existing.woff2_sha256 === EXPECTED_HAFS_SMART.woff2Sha256 &&
        existing.ttf_sha256 === EXPECTED_HAFS_SMART.ttfSha256;

      if (!hashesMatch) {
        throw new Error(
          `Existing Hafs Smart manifest checksum mismatch for ${EXPECTED_HAFS_SMART.datasetKey}. Refusing to overwrite immutable display records.`
        );
      }

      if (countsMatch) {
        return { skipped: true, driver: 'sqlite', sqlitePath, verseCount: EXPECTED_HAFS_SMART.verseCount };
      }

      throw new Error(
        `Existing Hafs Smart manifest is present but verse count is incomplete. Refusing to mutate immutable display records.`
      );
    }

    const { xmlSha256, woff2Sha256, ttfSha256, rows, stats } = loadAndVerifyHafsSmartResources(resourcesDir);

    const insertVerse = db.prepare(`
      INSERT INTO qke_mushaf_display_verses (
        surah_number, ayah_number, row_id, jozz, page, line_start, line_end,
        sura_name_ar, sura_name_en, aya_text, aya_text_emlaey, source_sha256
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertManifest = db.prepare(`
      INSERT INTO qke_mushaf_display_manifest (
        dataset_key, source_filename, source_sha256, woff2_sha256, ttf_sha256,
        verse_count, surah_count, page_count, juz_count,
        license_label, license_status, seeded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        insertVerse.run(
          row.surahNumber,
          row.ayahNumber,
          row.rowId,
          row.jozz,
          row.page,
          row.lineStart,
          row.lineEnd,
          row.suraNameAr,
          row.suraNameEn,
          row.ayaText,
          row.ayaTextEmlaey,
          xmlSha256
        );
      }
      insertManifest.run(
        EXPECTED_HAFS_SMART.datasetKey,
        EXPECTED_HAFS_SMART.xmlFilename,
        xmlSha256,
        woff2Sha256,
        ttfSha256,
        stats.verseCount,
        stats.surahCount,
        stats.pageCount,
        stats.juzCount,
        EXPECTED_HAFS_SMART.licenseLabel,
        'approved_non_commercial_unmodified',
        new Date().toISOString()
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore if not in WAL mode
    }

    return {
      skipped: false,
      driver: 'sqlite',
      sqlitePath,
      ...stats,
      xmlSha256,
      woff2Sha256,
      ttfSha256
    };
  } catch (err) {
    if (attempt === 0 && isSqliteCorruptionError(err)) {
      console.warn(`[hafs-smart] Detected corrupted SQLite database at ${sqlitePath}; rebuilding cleanly.`);
      try {
        db.close();
      } catch {
        // ignore close error
      }
      removeSqliteFiles(sqlitePath);
      return seedHafsSmartSqlite(sqlitePath, resourcesDir, 1);
    }
    throw err;
  } finally {
    try {
      db.close();
    } catch {
      // ignore if already closed during rebuild
    }
  }
}

export async function seedHafsSmartPostgres(databaseUrl, resourcesDir = path.join(REPO_ROOT, 'resources')) {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to seed PostgreSQL.');
  }
  const { default: pg } = await import(/* webpackIgnore: true */ 'pg');
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 2,
    connectionTimeoutMillis: 5000,
    application_name: 'qke-hafs-smart-seeder'
  });

  try {
    const manifestRes = await pool.query(
      `SELECT dataset_key, source_sha256, woff2_sha256, ttf_sha256, verse_count
       FROM qke_mushaf_display_manifest
       WHERE dataset_key = $1`,
      [EXPECTED_HAFS_SMART.datasetKey]
    );

    if (manifestRes.rowCount > 0) {
      const existing = manifestRes.rows[0];
      const hashesMatch =
        existing.source_sha256 === EXPECTED_HAFS_SMART.xmlSha256 &&
        existing.woff2_sha256 === EXPECTED_HAFS_SMART.woff2Sha256 &&
        existing.ttf_sha256 === EXPECTED_HAFS_SMART.ttfSha256;

      if (!hashesMatch) {
        throw new Error(
          `Existing Hafs Smart manifest checksum mismatch for ${EXPECTED_HAFS_SMART.datasetKey}. Refusing to overwrite immutable display records.`
        );
      }

      const countRes = await pool.query('SELECT COUNT(*)::int AS cnt FROM qke_mushaf_display_verses');
      if (Number(existing.verse_count) === EXPECTED_HAFS_SMART.verseCount && countRes.rows[0].cnt === EXPECTED_HAFS_SMART.verseCount) {
        return { skipped: true, driver: 'postgres', verseCount: EXPECTED_HAFS_SMART.verseCount };
      }

      throw new Error('Existing Hafs Smart manifest is present but verse count is incomplete.');
    }

    const { xmlSha256, woff2Sha256, ttfSha256, rows, stats } = loadAndVerifyHafsSmartResources(resourcesDir);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const chunkSize = 250;
      for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize);
        const params = [];
        const placeholders = chunk.map((row, idx) => {
          const offset = idx * 12;
          params.push(
            row.surahNumber,
            row.ayahNumber,
            row.rowId,
            row.jozz,
            row.page,
            row.lineStart,
            row.lineEnd,
            row.suraNameAr,
            row.suraNameEn,
            row.ayaText,
            row.ayaTextEmlaey,
            xmlSha256
          );
          return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8}, $${offset + 9}, $${offset + 10}, $${offset + 11}, $${offset + 12})`;
        });

        await client.query(
          `INSERT INTO qke_mushaf_display_verses (
            surah_number, ayah_number, row_id, jozz, page, line_start, line_end,
            sura_name_ar, sura_name_en, aya_text, aya_text_emlaey, source_sha256
          ) VALUES ${placeholders.join(', ')}`,
          params
        );
      }

      await client.query(
        `INSERT INTO qke_mushaf_display_manifest (
          dataset_key, source_filename, source_sha256, woff2_sha256, ttf_sha256,
          verse_count, surah_count, page_count, juz_count,
          license_label, license_status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          EXPECTED_HAFS_SMART.datasetKey,
          EXPECTED_HAFS_SMART.xmlFilename,
          xmlSha256,
          woff2Sha256,
          ttfSha256,
          stats.verseCount,
          stats.surahCount,
          stats.pageCount,
          stats.juzCount,
          EXPECTED_HAFS_SMART.licenseLabel,
          'approved_non_commercial_unmodified'
        ]
      );

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    return {
      skipped: false,
      driver: 'postgres',
      ...stats,
      xmlSha256,
      woff2Sha256,
      ttfSha256
    };
  } finally {
    await pool.end();
  }
}

async function main() {
  const driver = resolveDbDriver(process.env);
  if (driver === 'postgres') {
    const result = await seedHafsSmartPostgres((process.env.DATABASE_URL || '').trim());
    if (result.skipped) {
      console.log(`[hafs-smart] Already seeded in PostgreSQL (${result.verseCount} verses, checksum verified).`);
    } else {
      console.log(`[hafs-smart] Seeded ${result.verseCount} verses / ${result.pageCount} pages into PostgreSQL.`);
    }
    return;
  }

  const sqlitePath = resolveSqlitePath(process.env);
  const result = seedHafsSmartSqlite(sqlitePath);
  if (result.skipped) {
    console.log(`[hafs-smart] Already seeded in SQLite (${result.verseCount} verses, checksum verified).`);
  } else {
    console.log(`[hafs-smart] Seeded ${result.verseCount} verses / ${result.pageCount} pages into ${sqlitePath}.`);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main().catch((err) => {
    console.error('[hafs-smart] Fatal error:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
