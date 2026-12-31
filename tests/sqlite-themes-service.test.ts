import test from 'node:test';
import assert from 'node:assert/strict';
import { SqliteDatabase } from '../packages/database/src/index.ts';
import { ensureSqliteThemesSchema } from '../apps/api/src/themes/themes.sqlite-schema.ts';
import { ThemesService } from '../apps/api/src/themes/themes.service.ts';

const author = {
  id: 'author-1',
  email: 'author@example.test',
  displayName: 'Author',
  sessionId: 'session-author',
  permissions: ['qke.themes.manage', 'qke.themes.review', 'qke.themes.admin']
};
const reviewer = { ...author, id: 'reviewer-2', email: 'reviewer@example.test', sessionId: 'session-reviewer' };

test('SQLite theme schema supports draft, review, publication, labels and audit reads', async () => {
  const database = new SqliteDatabase(':memory:');
  try {
    database.exec(`
      CREATE TABLE quran_verses (id TEXT PRIMARY KEY, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, text_original TEXT NOT NULL);
      CREATE TABLE quran_word_occurrences (id TEXT PRIMARY KEY, verse_id TEXT, position INTEGER NOT NULL, source_text TEXT NOT NULL);
      CREATE TABLE sources (id TEXT PRIMARY KEY, title TEXT NOT NULL, source_url TEXT, license_identifier TEXT, created_at TEXT);
      CREATE TABLE source_references (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, locator TEXT, chapter TEXT, section TEXT);
      CREATE TABLE claim_sources (claim_id TEXT NOT NULL, source_reference_id TEXT NOT NULL, support_type TEXT NOT NULL DEFAULT 'supports', note TEXT, PRIMARY KEY(claim_id,source_reference_id)); CREATE TABLE qke_roles (id TEXT PRIMARY KEY, role_key TEXT NOT NULL UNIQUE, description TEXT); CREATE TABLE qke_permissions (id TEXT PRIMARY KEY, permission_key TEXT NOT NULL UNIQUE, description TEXT); CREATE TABLE qke_role_permissions (role_id TEXT NOT NULL, permission_id TEXT NOT NULL, PRIMARY KEY(role_id,permission_id)); INSERT INTO qke_roles(id,role_key) VALUES ('r1','qke_reviewer'),('r2','qke_senior_reviewer'),('r3','qke_administrator');
    `);
    await ensureSqliteThemesSchema(database);
    await ensureSqliteThemesSchema(database);
    const permissionGrants = await database.query<{ count: number }>("SELECT count(*) AS count FROM qke_role_permissions rp JOIN qke_permissions p ON p.id=rp.permission_id WHERE p.permission_key LIKE 'qke.themes.%'");
    assert.equal(Number(permissionGrants.rows[0]?.count), 9);
    const service = new ThemesService(database);
    const created = await service.create({
      slug: 'faith-and-belief',
      nodeKind: 'theme',
      labels: [{ locale: 'ar', label: 'الإيمان', labelType: 'preferred' }]
    }, author);
    assert.equal(created.status, 'draft');

    const admin = await service.adminGetTheme(created.id);
    assert.equal(admin.theme.slug, 'faith-and-belief');
    assert.equal(JSON.parse(String(admin.theme.labels))[0].label, 'الإيمان');

    await service.submit(created.id, author);
    await service.approveTheme(created.id, reviewer);
    const tree = await service.tree();
    assert.equal(tree.themes.length, 1);
    assert.equal(tree.themes[0]?.slug, 'faith-and-belief');

    const history = await service.listThemeEvents(created.id);
    assert.ok(history.events.length >= 3);
    assert.equal((await database.query<{ version: string }>('SELECT version FROM qke_schema_migrations WHERE version=$1', ['025_quranic_themes_sqlite'])).rows.length, 1);
  } finally {
    await database.close();
  }
});

test('SQLite theme schema enforces preferred Arabic label uniqueness and immutable audit', async () => {
  const database = new SqliteDatabase(':memory:');
  try {
    database.exec(`
      CREATE TABLE quran_verses (id TEXT PRIMARY KEY, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, text_original TEXT NOT NULL);
      CREATE TABLE quran_word_occurrences (id TEXT PRIMARY KEY, verse_id TEXT, position INTEGER NOT NULL, source_text TEXT NOT NULL);
      CREATE TABLE sources (id TEXT PRIMARY KEY, title TEXT NOT NULL, source_url TEXT, license_identifier TEXT, created_at TEXT);
      CREATE TABLE source_references (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, locator TEXT, chapter TEXT, section TEXT);
      CREATE TABLE claim_sources (claim_id TEXT NOT NULL, source_reference_id TEXT NOT NULL, support_type TEXT NOT NULL DEFAULT 'supports', note TEXT, PRIMARY KEY(claim_id,source_reference_id));
    `);
    await ensureSqliteThemesSchema(database);
    const service = new ThemesService(database);
    const created = await service.create({
      slug: 'mercy',
      nodeKind: 'concept',
      labels: [{ locale: 'ar', label: 'الرحمة', labelType: 'preferred' }]
    }, author);
    await assert.rejects(
      service.addLabel(created.id, { locale: 'ar', label: 'رحمة', labelType: 'preferred' }, author)
    );
    await assert.rejects(
      database.query('DELETE FROM qke_theme_node_events WHERE theme_id=$1', [created.id]),
      /append-only/
    );
  } finally {
    await database.close();
  }
});

test('SQLite theme assignments use canonical verse words and evidence references', async () => {
  const database = new SqliteDatabase(':memory:');
  try {
    database.exec("CREATE TABLE quran_verses (id TEXT PRIMARY KEY, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, text_original TEXT NOT NULL); CREATE TABLE quran_word_occurrences (id TEXT PRIMARY KEY, verse_id TEXT, position INTEGER NOT NULL, source_text TEXT NOT NULL); CREATE TABLE sources (id TEXT PRIMARY KEY, title TEXT NOT NULL, source_url TEXT, license_identifier TEXT, created_at TEXT); CREATE TABLE source_references (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, locator TEXT, chapter TEXT, section TEXT); CREATE TABLE claim_sources (claim_id TEXT NOT NULL, source_reference_id TEXT NOT NULL, support_type TEXT NOT NULL DEFAULT 'supports', note TEXT, PRIMARY KEY(claim_id,source_reference_id)); INSERT INTO quran_verses VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc',1,1,'بسم الله'); INSERT INTO quran_word_occurrences VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','cccccccc-cccc-4ccc-8ccc-cccccccccccc',1,'بسم'); INSERT INTO sources VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Reference Book','https://example.test','CC-BY','2026-12-31'); INSERT INTO source_references VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','p. 1','Chapter 1','Section A');");
    await ensureSqliteThemesSchema(database);
    const service = new ThemesService(database);
    const created = await service.create({ slug: 'divine-name', nodeKind: 'concept', labels: [{ locale: 'ar', label: 'اسم الله', labelType: 'preferred' }] }, author);
    await service.submit(created.id, author);
    await service.approveTheme(created.id, reviewer);
    const sources = await service.listSourceReferences('Reference');
    assert.equal(sources.sourceReferences.length, 1);
    const assignment = await service.createAssignment({ themeId: created.id, surahNumber: 1, ayahNumber: 1, assertionKind: 'explicit', evidenceNote: 'Evidence tied to a cited source.', annotationMethod: 'human', sources: [{ sourceReferenceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', supportType: 'supports' }] }, author);
    await service.submitAssignment(assignment.assignmentId, author);
    await service.approveAssignment(assignment.assignmentId, reviewer);
    assert.equal((await service.listVerseThemes(1, 1)).total, 1);
    assert.equal((await service.listThemeVerses(created.id)).assignments.length, 1);
  } finally {
    await database.close();
  }
});

test('SQLite semantic relations preserve lifecycle event types and evidence provenance', async () => {
  const database = new SqliteDatabase(':memory:');
  try {
    database.exec("CREATE TABLE quran_verses (id TEXT PRIMARY KEY, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, text_original TEXT NOT NULL); CREATE TABLE quran_word_occurrences (id TEXT PRIMARY KEY, verse_id TEXT, position INTEGER NOT NULL, source_text TEXT NOT NULL); CREATE TABLE sources (id TEXT PRIMARY KEY, title TEXT NOT NULL, source_url TEXT, license_identifier TEXT, created_at TEXT); CREATE TABLE source_references (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, locator TEXT, chapter TEXT, section TEXT); CREATE TABLE claim_sources (claim_id TEXT NOT NULL, source_reference_id TEXT NOT NULL, support_type TEXT NOT NULL DEFAULT 'supports', note TEXT, PRIMARY KEY(claim_id,source_reference_id)); INSERT INTO sources VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Fixture source','https://example.invalid','test-only','2026-12-31'); INSERT INTO source_references VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','fixture','Chapter','Section');");
    await ensureSqliteThemesSchema(database);
    const service = new ThemesService(database);
    const first = await service.create({ slug: 'mercy-concept', nodeKind: 'concept', labels: [{ locale: 'ar', label: 'الرحمة', labelType: 'preferred' }] }, author);
    const second = await service.create({ slug: 'compassion-concept', nodeKind: 'concept', labels: [{ locale: 'ar', label: 'الرأفة', labelType: 'preferred' }] }, author);
    await service.submit(first.id, author);
    await service.submit(second.id, author);
    await service.approveTheme(first.id, reviewer);
    await service.approveTheme(second.id, reviewer);
    const relation = await service.addRelation(first.id, { objectThemeId: second.id, relationType: 'related_to', evidenceNote: 'Related concepts supported by the cited source.', sources: [{ sourceReferenceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', supportType: 'supports' }] }, author);
    await service.submitRelation(relation.relationId, author);
    await service.approveRelation(relation.relationId, reviewer);
    const events = await database.query<{ event_type: string }>("SELECT event_type FROM qke_theme_editorial_events WHERE subject_type='relation' AND subject_id=$1 ORDER BY created_at,id", [relation.relationId]);
    assert.deepEqual(events.rows.map(row => row.event_type).sort(), ['approved', 'created', 'submitted']);
    assert.equal((await service.listThemeRelations(first.id)).total, 1);
  } finally {
    await database.close();
  }
});

test('SQLite theme hierarchy trigger rejects self-parenting and ancestor cycles', async () => {
  const database = new SqliteDatabase(':memory:');
  try {
    database.exec(`
      CREATE TABLE quran_verses (id TEXT PRIMARY KEY, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, text_original TEXT NOT NULL);
      CREATE TABLE quran_word_occurrences (id TEXT PRIMARY KEY, verse_id TEXT, position INTEGER NOT NULL, source_text TEXT NOT NULL);
      CREATE TABLE sources (id TEXT PRIMARY KEY, title TEXT NOT NULL, source_url TEXT, license_identifier TEXT, created_at TEXT);
      CREATE TABLE source_references (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, locator TEXT, chapter TEXT, section TEXT);
      CREATE TABLE claim_sources (claim_id TEXT NOT NULL, source_reference_id TEXT NOT NULL, support_type TEXT NOT NULL DEFAULT 'supports', note TEXT, PRIMARY KEY(claim_id,source_reference_id));
    `);
    await ensureSqliteThemesSchema(database);
    const service = new ThemesService(database);
    const parent = await service.create({
      slug: 'hierarchy-parent',
      nodeKind: 'domain',
      labels: [{ locale: 'ar', label: 'الأصل', labelType: 'preferred' }]
    }, author);
    const child = await service.create({
      slug: 'hierarchy-child',
      nodeKind: 'theme',
      labels: [{ locale: 'ar', label: 'الفرع', labelType: 'preferred' }]
    }, author);

    await assert.rejects(
      database.query('UPDATE qke_theme_nodes SET parent_id=$1 WHERE id=$1', [parent.id]),
      /cannot be its own parent/
    );
    await database.query('UPDATE qke_theme_nodes SET parent_id=$1 WHERE id=$2', [parent.id, child.id]);
    await assert.rejects(
      database.query('UPDATE qke_theme_nodes SET parent_id=$1 WHERE id=$2', [child.id, parent.id]),
      /Theme hierarchy cycle detected/
    );

    const hierarchy = await database.query<{ id: string; parent_id: string | null }>(
      'SELECT id,parent_id FROM qke_theme_nodes WHERE id IN ($1,$2) ORDER BY id',
      [parent.id, child.id]
    );
    assert.equal(hierarchy.rows.find(row => row.id === child.id)?.parent_id, parent.id);
    assert.equal(hierarchy.rows.find(row => row.id === parent.id)?.parent_id, null);
  } finally {
    await database.close();
  }
});
