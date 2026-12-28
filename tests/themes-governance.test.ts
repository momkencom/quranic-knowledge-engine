import test from 'node:test';
import assert from 'node:assert/strict';
import { ConflictException, ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { ThemesService } from '../apps/api/src/themes/themes.service.ts';
import { ThemesAdminGuard } from '../apps/api/src/themes/themes.guards.ts';

const reviewer = {
  id: 'reviewer-1',
  email: 'reviewer@example.test',
  displayName: 'Reviewer',
  sessionId: 'session-1',
  permissions: ['qke.themes.review']
};

function executionContext(authorization = 'Bearer valid-token') {
  const request = { headers: { authorization } };
  return {
    context: {
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ setHeader: () => {} }) })
    } as unknown as ExecutionContext
  };
}

test('theme author cannot approve their own submission', async () => {
  const calls: string[] = [];
  const database = {
    pool: { connect: async () => ({
      query: async (sql: string) => {
        calls.push(sql);
        if (sql.includes('SELECT id,parent_id,created_by,status')) return { rows: [{ id:'theme-id',created_by: reviewer.id, parent_id: null, status: 'under_review' }] };
        return { rows: [] };
      },
      release: () => {}
    }) }
  };
  const service = new ThemesService(database as never);
  await assert.rejects(
    service.approveTheme('theme-id', reviewer),
    (error: unknown) => error instanceof ConflictException && /author cannot approve/i.test(error.message)
  );
  assert.equal(calls.filter(sql => sql.includes('UPDATE qke_theme_nodes')).length, 0, 'the theme status must not be updated after self-review is detected');
  assert.ok(calls.some(sql => sql.includes('FOR UPDATE')), 'the theme row must be locked before rejecting self-review');
});

test('theme retirement is rejected by the domain service without the admin permission', async () => {
  const database = { query: async () => { throw new Error('database must not be called'); } };
  const service = new ThemesService(database as never);
  await assert.rejects(
    service.retireTheme('theme-id', reviewer),
    (error: unknown) => error instanceof ForbiddenException && /qke\.themes\.admin/.test(error.message)
  );
});

test('theme approval requires the reviewer permission at the service boundary', async () => {
  const database = { query: async () => { throw new Error('database must not be called'); } };
  const service = new ThemesService(database as never);
  await assert.rejects(
    service.approveTheme('theme-id', { ...reviewer, permissions: [] }),
    (error: unknown) => error instanceof ForbiddenException && /qke\.themes\.review/.test(error.message)
  );
});

test('an administrator can retire a theme through the domain service', async () => {
  const database = { pool: { connect: async () => ({
    query: async (sql: string) => sql.includes('SELECT id,status FROM qke_theme_nodes')
      ? { rows: [{ id:'theme-id',status:'published' }] }
      : { rows: [{ id:'theme-id',status:'retired' }] },
    release: () => {}
  }) } };
  const service = new ThemesService(database as never);
  const result = await service.retireTheme('theme-id', { ...reviewer, permissions: ['qke.themes.admin'] });
  assert.equal(result.theme.status, 'retired');
});

test('ThemesAdminGuard rejects senior reviewers and accepts administrators', async () => {
  let permissions = ['qke.themes.review'];
  const auth = { authenticate: async () => ({ ...reviewer, permissions }) };
  const guard = new ThemesAdminGuard(auth as never);
  const { context } = executionContext();
  await assert.rejects(guard.canActivate(context), ForbiddenException);
  permissions = ['qke.themes.review', 'qke.themes.admin'];
  assert.equal(await guard.canActivate(context), true);
});


test('verse theme lookup validates coordinates before querying the database', async () => {
  let calls = 0;
  const database = { query: async () => { calls += 1; return { rows: [] }; } };
  const service = new ThemesService(database as never);
  await assert.rejects(service.listVerseThemes(0, 1), /surah/i);
  await assert.rejects(service.listVerseThemes(2, 0), /ayah/i);
  await assert.rejects(service.listVerseThemes(2, 1, 'bad locale'), /locale/i);
  assert.equal(calls, 0);
});

test('verse theme lookup returns only published themes with approved claims', async () => {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const database = {
    query: async (sql: string, values: unknown[] = []) => {
      calls.push({ sql, values });
      if (sql.includes('FROM quran_verses WHERE')) return { rows: [{ id: 'verse-id' }] };
      return { rows: [{ theme_id: 'theme-id', slug: 'prayer', label: 'الصلاة' }] };
    }
  };
  const service = new ThemesService(database as never);
  const result = await service.listVerseThemes(2, 255, 'ar');
  assert.equal(result.total, 1);
  assert.equal(result.annotations[0]?.theme_id, 'theme-id');
  assert.match(calls[1]!.sql, /n\.status='published'/);
  assert.match(calls[1]!.sql, /c\.review_status='approved'/);
  assert.deepEqual(calls[1]!.values, ['verse-id', 'ar']);
});

test('theme audit history is editor-accessible and bounded', async () => {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const database = { query: async (sql: string, values: unknown[] = []) => {
    calls.push({ sql, values });
    return { rows: calls.length === 1 ? [{ id: 'theme-id' }] : [{ id: 'event-id', event_type: 'created', request_id: 'request-id' }] };
  } };
  const service = new ThemesService(database as never);
  const result = await service.listThemeEvents('theme-id', 900);
  assert.equal(result.total, 1);
  assert.match(calls[1]!.sql, /before_state,after_state/);
  assert.deepEqual(calls[1]!.values, ['theme-id', 500]);
});
