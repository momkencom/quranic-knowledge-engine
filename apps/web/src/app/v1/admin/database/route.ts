import { NextResponse } from 'next/server';
import {
  deleteDatabaseRow,
  exportDatabaseSnapshot,
  getDatabaseOverview,
  inspectDatabaseTable,
  recordAuditLog,
  runDatabaseMaintenance,
  runSafeDatabaseQuery,
  type DbMaintenanceOp,
  type McpDb
} from '@qke/mcp';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb } from '@/lib/qke-db';
import { canManageMcp } from '@/lib/qke-mcp-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const actor = await authenticateBearer(request);
  if (!actor) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canManageMcp(actor.permissions)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });

  const db = getDb() as unknown as McpDb;
  const url = new URL(request.url);
  const action = url.searchParams.get('action') ?? '';

  try {
    if (action === 'export') {
      const snapshot = await exportDatabaseSnapshot(db);
      await recordAuditLog(db, {
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        authMethod: 'web_session',
        clientName: 'Database Console',
        toolName: 'admin_db_export',
        actionKind: 'database',
        scopes: ['db:read'],
        inputSummary: { tableCount: snapshot.tableCount, totalRows: snapshot.totalRows },
        outcome: 'ok'
      });

      const body = JSON.stringify(snapshot, null, 2);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      };
      if (url.searchParams.get('download') === '1') {
        headers['Content-Disposition'] = 'attachment; filename="midad-db-snapshot.json"';
      }
      return new NextResponse(body, { status: 200, headers });
    }

    const table = url.searchParams.get('table')?.trim() ?? '';
    if (table) {
      const page = Number(url.searchParams.get('page') ?? 1);
      const pageSize = Number(url.searchParams.get('pageSize') ?? 25);
      const search = url.searchParams.get('search')?.trim() || undefined;
      const sortBy = url.searchParams.get('sortBy')?.trim() || undefined;
      const sortDir = url.searchParams.get('sortDir')?.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
      const inspection = await inspectDatabaseTable(db, table, { page, pageSize, search, sortBy, sortDir });
      return NextResponse.json({ inspection }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const overview = await getDatabaseOverview(db);
    return NextResponse.json({ overview }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Database inspection failed.' },
      { status, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

export async function POST(request: Request) {
  const actor = await authenticateBearer(request);
  if (!actor) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canManageMcp(actor.permissions)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });

  const db = getDb() as unknown as McpDb;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const action = String(body.action ?? '');

  try {
    if (action === 'query') {
      const sql = typeof body.sql === 'string' ? body.sql : '';
      const mode = body.mode === 'write' ? 'write' : 'read';
      const maxRows = body.maxRows !== undefined ? Number(body.maxRows) : 200;
      const result = await runSafeDatabaseQuery(db, { sql, mode, maxRows });
      await recordAuditLog(db, {
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        authMethod: 'web_session',
        clientName: 'Database Console',
        toolName: mode === 'write' ? 'admin_db_write' : 'admin_db_query',
        actionKind: 'database',
        scopes: [mode === 'write' ? 'db:admin' : 'db:read'],
        inputSummary: { mode, statementKind: result.statementKind, rowCount: result.rowCount },
        outcome: 'ok',
        durationMs: result.durationMs
      });
      return NextResponse.json({ result }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'delete_row') {
      const table = String(body.table ?? '');
      const primaryKeyColumn = String(body.primaryKeyColumn ?? '');
      const primaryKeyValue = body.primaryKeyValue;
      if (typeof primaryKeyValue !== 'string' && typeof primaryKeyValue !== 'number') {
        return NextResponse.json({ error: 'Valid primaryKeyValue is required.' }, { status: 400 });
      }
      const deleted = await deleteDatabaseRow(db, { table, primaryKeyColumn, primaryKeyValue });
      await recordAuditLog(db, {
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        authMethod: 'web_session',
        clientName: 'Database Console',
        toolName: 'admin_db_delete_row',
        actionKind: 'database',
        scopes: ['db:admin'],
        inputSummary: { table: deleted.table, primaryKeyColumn, deletedCount: deleted.deletedCount },
        outcome: 'ok'
      });
      return NextResponse.json({ deleted }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'maintenance') {
      const op = String(body.operation ?? '');
      if (!['integrity_check', 'analyze', 'checkpoint', 'vacuum'].includes(op)) {
        return NextResponse.json({ error: 'Invalid maintenance operation.' }, { status: 400 });
      }
      const maintenance = await runDatabaseMaintenance(db, op as DbMaintenanceOp);
      await recordAuditLog(db, {
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        authMethod: 'web_session',
        clientName: 'Database Console',
        toolName: 'admin_db_maintenance',
        actionKind: 'database',
        scopes: ['db:admin'],
        inputSummary: { operation: op, ok: maintenance.ok },
        outcome: maintenance.ok ? 'ok' : 'error',
        durationMs: maintenance.durationMs
      });
      return NextResponse.json({ maintenance }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'run_seeds') {
      const target = String(body.target ?? 'all');
      if (!['all', 'hafs', 'qul'].includes(target)) {
        return NextResponse.json({ error: 'Invalid seed target.' }, { status: 400 });
      }
      const force = Boolean(body.force);
      const fs = await import('node:fs');
      const path = await import('node:path');
      const { execFile } = await import('node:child_process');
      const { promisify } = await import('node:util');
      const execFileAsync = promisify(execFile);

      const candidates = [
        process.cwd(),
        path.resolve(process.cwd(), '..'),
        path.resolve(process.cwd(), '../..')
      ];
      const repoRoot = candidates.find((dir) =>
        fs.existsSync(path.join(dir, 'scripts', 'seed-hafs-smart.mjs')) &&
        fs.existsSync(path.join(dir, 'scripts', 'merge-qul-to-midad.mjs'))
      );
      if (!repoRoot) {
        return NextResponse.json(
          { error: 'Seed scripts directory could not be located on the server.' },
          { status: 500, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const scriptsDir = path.resolve(repoRoot, 'scripts');
      const plan: Array<{ id: 'hafs' | 'qul'; label: string; scriptName: string; args: string[] }> = [];
      if (target === 'all' || target === 'hafs') {
        plan.push({
          id: 'hafs',
          label: 'Hafs Smart Mushaf',
          scriptName: 'seed-hafs-smart.mjs',
          args: []
        });
      }
      if (target === 'all' || target === 'qul') {
        plan.push({
          id: 'qul',
          label: 'QUL Corpus & Morphology',
          scriptName: 'merge-qul-to-midad.mjs',
          args: force ? ['--force'] : []
        });
      }

      const totalStartMs = Date.now();
      const steps: Array<{ id: string; label: string; ok: boolean; durationMs: number; output: string }> = [];
      const combinedLines: string[] = [];

      for (const step of plan) {
        const scriptPath = path.resolve(scriptsDir, step.scriptName);
        if (!scriptPath.startsWith(scriptsDir + path.sep)) {
          throw new Error('Invalid seed script path.');
        }
        const stepStartMs = Date.now();
        try {
          const { stdout, stderr } = await execFileAsync(process.execPath, [scriptPath, ...step.args], {
            cwd: repoRoot,
            timeout: 120_000,
            maxBuffer: 4 * 1024 * 1024,
            encoding: 'utf8'
          });
          const output = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n').slice(0, 2500);
          const stepDurationMs = Date.now() - stepStartMs;
          steps.push({ id: step.id, label: step.label, ok: true, durationMs: stepDurationMs, output });
          combinedLines.push(`[${step.label}] (${stepDurationMs}ms)\n${output || 'Completed.'}`);
        } catch (err: unknown) {
          const stepDurationMs = Date.now() - stepStartMs;
          const execErr = err as { stdout?: string; stderr?: string; message?: string };
          const output = [execErr.stderr?.trim(), execErr.stdout?.trim(), execErr.message]
            .filter(Boolean)
            .join('\n')
            .slice(0, 2500);
          steps.push({ id: step.id, label: step.label, ok: false, durationMs: stepDurationMs, output });
          combinedLines.push(`[${step.label}] FAILED (${stepDurationMs}ms)\n${output}`);
          const durationMs = Date.now() - totalStartMs;
          await recordAuditLog(db, {
            actorUserId: actor.id,
            actorLabel: actor.displayName,
            authMethod: 'web_session',
            clientName: 'Database Console',
            toolName: 'admin_run_seeds',
            actionKind: 'database',
            scopes: ['db:admin'],
            inputSummary: { target, force, failedStep: step.id },
            outcome: 'error',
            errorMessage: output.slice(0, 500),
            durationMs
          });
          return NextResponse.json(
            {
              error: `${step.label} failed.`,
              seedReport: {
                target,
                force,
                ok: false,
                durationMs,
                steps
              },
              output: combinedLines.join('\n\n').slice(0, 4000)
            },
            { status: 500, headers: { 'Cache-Control': 'no-store' } }
          );
        }
      }

      const durationMs = Date.now() - totalStartMs;
      const combinedOutput = combinedLines.join('\n\n').slice(0, 4000);
      await recordAuditLog(db, {
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        authMethod: 'web_session',
        clientName: 'Database Console',
        toolName: 'admin_run_seeds',
        actionKind: 'database',
        scopes: ['db:admin'],
        inputSummary: { target, force, steps: steps.map((s) => ({ id: s.id, ok: s.ok, durationMs: s.durationMs })) },
        outcome: 'ok',
        durationMs
      });

      return NextResponse.json(
        {
          ok: true,
          durationMs,
          output: combinedOutput,
          seedReport: {
            target,
            force,
            ok: true,
            durationMs,
            steps
          }
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json({ error: `Unknown database action: ${action}` }, { status: 400 });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    const message = err instanceof Error ? err.message : 'Database operation failed.';
    await recordAuditLog(db, {
      actorUserId: actor.id,
      actorLabel: actor.displayName,
      authMethod: 'web_session',
      clientName: 'Database Console',
      toolName: `admin_db_${action || 'unknown'}`,
      actionKind: 'database',
      outcome: 'error',
      errorMessage: message
    });
    return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
  }
}
