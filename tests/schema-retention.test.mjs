import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();

function readRepoFile(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('runtime-backed curated themes table remains in SQLite schema and migration history', () => {
  const sqliteSchema = readRepoFile('apps/web/src/lib/qke-db.ts');
  const migration = readRepoFile('database/migrations/020_qul_curated_knowledge_crud.sql');
  const runtime = readRepoFile('apps/web/src/lib/qke-qul-knowledge.ts');
  const mcpDatabaseOps = readRepoFile('apps/mcp/src/database-ops.ts');

  assert.match(runtime, /FROM qke_curated_themes/);
  assert.match(runtime, /INSERT INTO qke_curated_themes/);
  assert.match(sqliteSchema, /CREATE TABLE IF NOT EXISTS qke_curated_themes\s*\(/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS qke_curated_themes\s*\(/);
  assert.match(mcpDatabaseOps, /'qke_curated_themes'/);
});

test('new editorial theme tables coexist with legacy curated themes', () => {
  const migration = readRepoFile('database/migrations/021_original_quranic_themes.sql');

  assert.match(migration, /qke_curated_themes remain untouched/i);
  for (const table of [
    'qke_theme_nodes',
    'qke_theme_labels',
    'qke_theme_relations',
    'qke_theme_assignments'
  ]) {
    assert.match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\s*\\(`));
  }
});
