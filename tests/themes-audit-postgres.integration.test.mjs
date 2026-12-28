import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';

const databaseUrl = process.env.DATABASE_URL;
test('Quranic theme node events capture snapshots and reject mutation', { skip: !databaseUrl }, async () => {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query(`INSERT INTO qke_theme_nodes(slug,node_kind,created_by,updated_by) VALUES($1,'theme','audit-test','audit-test') RETURNING id`, [`audit-test-${randomUUID()}`]);
    const id = inserted.rows[0].id;
    const created = await client.query('SELECT * FROM qke_theme_node_events WHERE theme_id=$1', [id]);
    assert.equal(created.rowCount, 1);
    assert.equal(created.rows[0].event_type, 'created');
    assert.equal(created.rows[0].before_state, null);
    assert.equal(created.rows[0].after_state.status, 'draft');
    assert.ok(created.rows[0].request_id);
    await client.query("UPDATE qke_theme_nodes SET status='under_review',updated_by='audit-reviewer' WHERE id=$1", [id]);
    const events = await client.query('SELECT * FROM qke_theme_node_events WHERE theme_id=$1', [id]);
    assert.equal(events.rowCount, 2);
    const changed = events.rows.find((event) => event.event_type === 'status_changed');
    assert.ok(changed);
    assert.equal(changed.before_state.status, 'draft');
    assert.equal(changed.after_state.status, 'under_review');
    assert.equal(changed.actor_ref, 'audit-reviewer');
    await client.query('SAVEPOINT immutable_update');
    await assert.rejects(client.query("UPDATE qke_theme_node_events SET event_type='updated' WHERE theme_id=$1", [id]), /append-only/);
    await client.query('ROLLBACK TO SAVEPOINT immutable_update');
    await client.query('SAVEPOINT immutable_delete');
    await assert.rejects(client.query('DELETE FROM qke_theme_node_events WHERE theme_id=$1', [id]), /append-only/);
    await client.query('ROLLBACK TO SAVEPOINT immutable_delete');
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    await pool.end();
  }
});
