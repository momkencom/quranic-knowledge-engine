import test from 'node:test';
import assert from 'node:assert/strict';
import { QURANIC_THEME_WRITE_TOOLS } from '../apps/mcp/src/tools-themes-write.ts';
import { QURANIC_THEME_TOOLS } from '../apps/mcp/src/tools-themes.ts';

const byName = (name: string) => {
  const tool = QURANIC_THEME_WRITE_TOOLS.find((item) => item.name === name);
  assert.ok(tool, `missing MCP tool ${name}`);
  return tool;
};

test('Quranic theme MCP mutations are scoped, non-readonly and confirmation-gated', () => {
  assert.equal(QURANIC_THEME_WRITE_TOOLS.length, 20);
  assert.equal(QURANIC_THEME_TOOLS.some((tool) => tool.name === 'quran_get_theme_events' && tool.readOnly === true && tool.requiredScope === 'themes:review'), true);
  for (const tool of QURANIC_THEME_WRITE_TOOLS) {
    assert.equal(tool.domain, 'themes');
    assert.equal(tool.readOnly, false);
    assert.equal(tool.defaultRequiresConfirmation, true);
    assert.equal(tool.inputSchema.additionalProperties, false);
  }
  assert.equal(byName('quran_retire_theme').requiredScope, 'themes:admin');
  assert.equal(byName('quran_approve_theme').requiredScope, 'themes:review');
  assert.equal(byName('quran_create_theme').requiredScope, 'themes:write');
  assert.equal(byName('quran_update_theme').requiredScope, 'themes:write');
  assert.equal(byName('quran_create_theme_label').requiredScope, 'themes:write');
  assert.equal(byName('quran_approve_theme_relation').requiredScope, 'themes:review');
  assert.equal(byName('quran_supersede_theme_assignment').requiredScope, 'themes:review');
});

test('MCP theme approval rejects self-approval before writing', async () => {
  const calls: string[] = [];
  const db = {
    withTransaction: async (fn: (client: unknown) => Promise<unknown>) => fn({
      driver: 'postgres',
      query: async (sql: string) => {
        calls.push(sql);
        return { rows: [{ parent_id: null, parent_status: null, created_by: 'author-1', status: 'under_review' }], rowCount: 1 };
      }
    })
  };
  const tool = byName('quran_approve_theme');
  await assert.rejects(tool.execute({ themeId: '11111111-1111-4111-8111-111111111111' }, {
    db: db as never,
    principal: { userId: 'author-1', displayName: 'Author' } as never,
    publicBaseUrl: '', policy: {} as never
  }), /author cannot approve their own theme/i);
  assert.equal(calls.some((sql) => sql.includes('UPDATE qke_theme_nodes')), false);
});

test('MCP annotation approval requires an independent reviewer and evidence', async () => {
  const calls: string[] = [];
  const db = {
    withTransaction: async (fn: (client: unknown) => Promise<unknown>) => fn({
      driver: 'postgres',
      query: async (sql: string) => {
        calls.push(sql);
        if (sql.includes('FROM qke_theme_assignments')) return { rows: [{ claim_id: 'claim-1', created_by: 'author-1', theme_id: 'theme-1', review_status: 'under_review' }], rowCount: 1 };
        if (sql.includes('FROM qke_theme_nodes')) return { rows: [{ status: 'published' }], rowCount: 1 };
        if (sql.includes('FROM claim_sources')) return { rows: [{ count: '0' }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
    })
  };
  const tool = byName('quran_approve_theme_assignment');
  await assert.rejects(tool.execute({ assignmentId: '11111111-1111-4111-8111-111111111111' }, {
    db: db as never,
    principal: { userId: 'reviewer-2', displayName: 'Reviewer' } as never,
    publicBaseUrl: '', policy: {} as never
  }), /supporting source/i);
  assert.equal(calls.some((sql) => sql.includes("SET review_status='approved'")), false);
});

test('MCP theme creation uses the shared REST validation contract before opening a transaction', async () => {
  let transactions = 0;
  const tool = byName('quran_create_theme');
  await assert.rejects(tool.execute({
    slug: 'shared-validation',
    labels: [
      { locale: 'ar', label: 'موضوع', labelType: 'preferred' },
      { locale: 'ar', label: 'موضوع بديل', labelType: 'preferred' }
    ]
  }, {
    db: { withTransaction: async () => { transactions += 1; return {}; } } as never,
    principal: { userId: 'editor-1', displayName: 'Editor' } as never,
    publicBaseUrl: '', policy: {} as never
  }), /only one preferred label per locale/i);
  assert.equal(transactions, 0);
});

test('MCP assignment creation uses the shared REST validation contract before writing', async () => {
  let transactions = 0;
  const tool = byName('quran_create_theme_assignment');
  await assert.rejects(tool.execute({
    themeId: '11111111-1111-4111-8111-111111111111',
    surah: 2,
    ayah: 255,
    spanStartWord: 8,
    spanEndWord: 7,
    assertionKind: 'explicit',
    evidenceNote: 'Evidence rationale',
    sources: [{ sourceReferenceId: '22222222-2222-4222-8222-222222222222' }]
  }, {
    db: { withTransaction: async () => { transactions += 1; return {}; } } as never,
    principal: { userId: 'editor-1', displayName: 'Editor' } as never,
    publicBaseUrl: '', policy: {} as never
  }), /spanEndWord must be an integer/i);
  assert.equal(transactions, 0);
});
