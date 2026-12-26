import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  EXPECTED_HAFS_SMART,
  REPO_ROOT,
  parseHafsSmartXml,
  seedHafsSmartSqlite,
  sha256File,
  validateHafsSmartRows
} from '../scripts/seed-hafs-smart.mjs';

const RESOURCES_DIR = path.join(REPO_ROOT, 'resources');
const PUBLIC_WOFF2_PATH = path.join(REPO_ROOT, 'apps', 'web', 'public', 'fonts', 'hafssmart.8.woff2');

test('KFGQPC Hafs Smart resource checksums and public WOFF2 copy match verbatim', () => {
  const xmlPath = path.join(RESOURCES_DIR, EXPECTED_HAFS_SMART.xmlFilename);
  const ttfPath = path.join(RESOURCES_DIR, EXPECTED_HAFS_SMART.ttfFilename);
  const woff2Path = path.join(RESOURCES_DIR, EXPECTED_HAFS_SMART.woff2Filename);

  assert.equal(sha256File(xmlPath), EXPECTED_HAFS_SMART.xmlSha256);
  assert.equal(sha256File(ttfPath), EXPECTED_HAFS_SMART.ttfSha256);
  assert.equal(sha256File(woff2Path), EXPECTED_HAFS_SMART.woff2Sha256);
  assert.ok(fs.existsSync(PUBLIC_WOFF2_PATH), 'public/fonts/hafssmart.8.woff2 must exist');
  assert.equal(sha256File(PUBLIC_WOFF2_PATH), EXPECTED_HAFS_SMART.woff2Sha256);
});

test('hafssmart.8.woff2 has valid WOFF2 container header', () => {
  const buf = fs.readFileSync(PUBLIC_WOFF2_PATH);
  assert.equal(buf.subarray(0, 4).toString('ascii'), 'wOF2');
  assert.equal(buf.readUInt32BE(8), 90512);
  assert.equal(buf.readUInt16BE(12), 12);
});

test('hafs_smart_v8.xml passes full structural and PUA isolation checks', () => {
  const xml = fs.readFileSync(path.join(RESOURCES_DIR, EXPECTED_HAFS_SMART.xmlFilename), 'utf8');
  const rows = parseHafsSmartXml(xml);
  const stats = validateHafsSmartRows(rows);

  assert.deepEqual(stats, {
    verseCount: 6236,
    surahCount: 114,
    pageCount: 604,
    juzCount: 30
  });

  const puaRegex = /[\uE000-\uF8FF]/;
  const tashkeelRegex = /[\u064B-\u065F\u0670]/;

  let puaDisplayCount = 0;
  for (const row of rows) {
    if (puaRegex.test(row.ayaText)) puaDisplayCount += 1;
    assert.equal(puaRegex.test(row.ayaTextEmlaey), false, `PUA leaked into aya_text_emlaey on ${row.surahNumber}:${row.ayahNumber}`);
    assert.equal(tashkeelRegex.test(row.ayaTextEmlaey), false, `Tashkeel leaked into aya_text_emlaey on ${row.surahNumber}:${row.ayahNumber}`);
  }
  assert.equal(puaDisplayCount, 6236, 'All 6,236 display aya_text entries use KFGQPC PUA glyphs');
});

test('seedHafsSmartSqlite is atomic, idempotent, and rejects checksum drift', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-hafs-smart-test-'));
  const sqlitePath = path.join(tmpDir, 'test.sqlite');

  try {
    const first = seedHafsSmartSqlite(sqlitePath, RESOURCES_DIR);
    assert.equal(first.skipped, false);
    assert.equal(first.verseCount, 6236);
    assert.equal(first.pageCount, 604);

    const second = seedHafsSmartSqlite(sqlitePath, RESOURCES_DIR);
    assert.equal(second.skipped, true);
    assert.equal(second.verseCount, 6236);

    const builtin = process.getBuiltinModule('node:sqlite');
    const db = new builtin.DatabaseSync(sqlitePath);
    try {
      db.prepare('UPDATE qke_mushaf_display_manifest SET source_sha256 = ? WHERE dataset_key = ?').run(
        '0'.repeat(64),
        EXPECTED_HAFS_SMART.datasetKey
      );
    } finally {
      db.close();
    }

    assert.throws(
      () => seedHafsSmartSqlite(sqlitePath, RESOURCES_DIR),
      /checksum mismatch/i
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
