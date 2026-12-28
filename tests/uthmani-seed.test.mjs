import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('legacy Quran dumps are absent and the QUL bundle is the retained source', () => {
  const resources = path.join(ROOT, 'resources');
  assert.equal(fs.existsSync(path.join(resources, 'uthmani.json')), false);
  assert.equal(fs.existsSync(path.join(resources, 'uthmani-manifest.json')), false);
  assert.equal(fs.existsSync(path.join(resources, 'uthmani-words')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'scripts/seed-uthmani.mjs')), false);
  assert.equal(fs.existsSync(path.join(resources, 'qul-bundle.zip')), true);
});

test('QUL seeding uses the cross-database importer and retains the explicit PostgreSQL importer', () => {
  const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(packageJson.scripts['data:seed:qul'], 'node scripts/merge-qul-to-midad.mjs');
  assert.equal(packageJson.scripts['data:seed:qul:postgres'], 'node scripts/seed-qul.mjs');
  const migration = fs.readFileSync(path.join(ROOT, 'database/migrations/015_qul_unified_datasets.sql'), 'utf8');
  assert.match(migration, /CREATE TABLE IF NOT EXISTS qke_qul_datasets/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS qke_qul_records/);
  const seeder = fs.readFileSync(path.join(ROOT, 'scripts/seed-qul.mjs'), 'utf8');
  assert.match(seeder, /qke_qul_records/);
  const importer = fs.readFileSync(path.join(ROOT, 'scripts/merge-qul-to-midad.mjs'), 'utf8');
  assert.match(importer, /qke_qul_records/);
  assert.doesNotMatch(importer, /ayah-theme|qke_curated_themes/i);
  assert.doesNotMatch(importer, /seedMorphologySqlite|qke_morphology_source_datasets|word_analyses|resourcesRoot, 'morphology'/i);
  const resourceList = importer.match(/const RESOURCE_SUBDIRS = \\[([\\s\\S]*?)\\];/)?.[1] ?? '';
  assert.doesNotMatch(resourceList, /ayah-theme|morphology/i);
});
