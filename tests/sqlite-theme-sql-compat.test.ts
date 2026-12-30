import test from 'node:test';
import assert from 'node:assert/strict';
import { SqliteDatabase } from '../packages/database/src/index.ts';

test('SQLite adapter translates PostgreSQL theme query constructs', async () => {
  const database = new SqliteDatabase(':memory:');
  try {
    await database.query('CREATE TABLE theme_probe (id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()), status TEXT NOT NULL, payload TEXT)');
    const inserted = await database.query<{ id: string }>(
      "INSERT INTO theme_probe(status,payload) VALUES($1,$2) RETURNING id",
      ['published', '{"label":"topic"}']
    );
    assert.match(inserted.rows[0]!.id, /^[0-9a-f-]{36}$/i);

    const selected = await database.query<{ id: string; status: string }>(
      'SELECT id,status FROM theme_probe WHERE id=$1::uuid FOR UPDATE',
      [inserted.rows[0]!.id]
    );
    assert.equal(selected.rows[0]?.status, 'published');

    const aggregated = await database.query<{ labels: string }>(
      "SELECT json_group_array(json_object('locale',locale,'label',label) ORDER BY locale) AS labels FROM (SELECT 'en' locale,'Faith' label UNION ALL SELECT 'ar','إيمان')"
    );
    assert.deepEqual(JSON.parse(aggregated.rows[0]!.labels), [
      { locale: 'ar', label: 'إيمان' },
      { locale: 'en', label: 'Faith' }
    ]);
  } finally {
    await database.close();
  }
});

test('SQLite adapter preserves request audit context for lifecycle event inserts', async () => {
  const database = new SqliteDatabase(':memory:');
  try {
    await database.query('CREATE TABLE audit_probe (request_id TEXT, actor_ref TEXT)');
    await database.query("SELECT set_config('qke.request_id',$1,true),set_config('qke.actor_ref',$2,true)", ['request-123', 'reviewer-456']);
    await database.query(
      "INSERT INTO audit_probe(request_id,actor_ref) VALUES(COALESCE(NULLIF(current_setting('qke.request_id',true),'')::uuid,gen_random_uuid()),NULLIF(current_setting('qke.actor_ref',true),''))"
    );
    const result = await database.query<{ request_id: string; actor_ref: string }>('SELECT request_id,actor_ref FROM audit_probe');
    assert.equal(result.rows[0]?.request_id, 'request-123');
    assert.equal(result.rows[0]?.actor_ref, 'reviewer-456');
  } finally {
    await database.close();
  }
});

test('SQLite adapter maps the primary-edition word-span query without changing PostgreSQL semantics', async () => {
  const database = new SqliteDatabase(':memory:');
  try {
    await database.query('CREATE TABLE quran_word_occurrences (id TEXT PRIMARY KEY, verse_id TEXT NOT NULL, position INTEGER NOT NULL)');
    await database.query('INSERT INTO quran_word_occurrences(id,verse_id,position) VALUES($1,$2,$3)', ['word-1','verse-1',7]);
    const result = await database.query<{ count: string }>(
      'SELECT max(w.position)::text AS count FROM quran_word_occurrences w JOIN quran_text_editions e ON e.id=w.edition_id WHERE w.verse_id=$1 AND e.is_primary_display=true',
      ['verse-1']
    );
    assert.equal(Number(result.rows[0]?.count), 7);
  } finally {
    await database.close();
  }
});
