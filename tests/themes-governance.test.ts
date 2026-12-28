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
      switchToHttp: () => ({ getRequest: () => request })
    } as unknown as ExecutionContext
  };
}

test('theme author cannot approve their own submission', async () => {
  const calls: string[] = [];
  const database = {
    query: async (sql: string) => {
      calls.push(sql);
      return { rows: [{ created_by: reviewer.id, parent_id: null, parent_status: null, status: 'under_review' }] };
    }
  };
  const service = new ThemesService(database as never);
  await assert.rejects(
    service.approveTheme('theme-id', reviewer),
    (error: unknown) => error instanceof ConflictException && /author cannot approve/i.test(error.message)
  );
  assert.equal(calls.length, 1, 'the theme status must not be updated after self-review is detected');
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
  const database = { query: async () => ({ rows: [{ id: 'theme-id', status: 'retired' }] }) };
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
