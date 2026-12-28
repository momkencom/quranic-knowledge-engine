import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { canManageMcp } from '@/lib/qke-mcp-access';
import {
  deleteCustomSetting,
  listAdminSettings,
  resetSettingsScope,
  updateSettingsBatch,
  upsertCustomSetting,
  type BuiltinSettingCategory,
  type SettingCategory,
  type SettingValueType
} from '@/lib/qke-settings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function canAdminSettings(permissions: readonly string[]): boolean {
  return canManageMcp(permissions);
}

export async function GET(request: Request) {
  const actor = await authenticateBearer(request);
  if (!actor) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canAdminSettings(actor.permissions)) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  try {
    const data = await listAdminSettings();
    const url = new URL(request.url);
    if (url.searchParams.get('export') === '1') {
      const payload = {
        exportedAt: new Date().toISOString(),
        schemaVersion: 1,
        settings: data.settings.map((s) => ({
          key: s.key,
          category: s.category,
          valueType: s.valueType,
          value: s.value,
          isBuiltin: s.isBuiltin,
          descriptionEn: s.descriptionEn,
          descriptionAr: s.descriptionAr
        }))
      };
      return new NextResponse(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="midad-admin-settings.json"',
          'Cache-Control': 'no-store'
        }
      });
    }

    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load settings.' },
      { status, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

export async function PATCH(request: Request) {
  const actor = await authenticateBearer(request);
  if (!actor) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canAdminSettings(actor.permissions)) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  try {
    const updates = Array.isArray(body.updates)
      ? body.updates
          .filter((item): item is { key: unknown; value: unknown } => Boolean(item && typeof item === 'object'))
          .map((item) => ({ key: String(item.key ?? ''), value: item.value }))
      : typeof body.key === 'string'
        ? [{ key: body.key, value: body.value }]
        : [];

    const note = typeof body.note === 'string' ? body.note : undefined;
    const summary = await updateSettingsBatch({
      updates,
      actorUserId: actor.id,
      actorLabel: actor.displayName,
      note
    });
    const refreshed = await listAdminSettings();
    return NextResponse.json({ ...summary, ...refreshed }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update settings.' },
      { status, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

export async function POST(request: Request) {
  const actor = await authenticateBearer(request);
  if (!actor) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canAdminSettings(actor.permissions)) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const action = String(body.action ?? '');
  const note = typeof body.note === 'string' ? body.note : undefined;

  try {
    if (action === 'upsert_custom') {
      const result = await upsertCustomSetting({
        key: String(body.key ?? ''),
        category: typeof body.category === 'string' ? (body.category as SettingCategory) : 'custom',
        valueType: String(body.valueType ?? 'string') as SettingValueType,
        value: body.value,
        descriptionEn: typeof body.descriptionEn === 'string' ? body.descriptionEn : undefined,
        descriptionAr: typeof body.descriptionAr === 'string' ? body.descriptionAr : undefined,
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        note
      });
      const refreshed = await listAdminSettings();
      return NextResponse.json({ ...result, ...refreshed }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'delete_custom') {
      await deleteCustomSetting({
        key: String(body.key ?? ''),
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        note
      });
      const refreshed = await listAdminSettings();
      return NextResponse.json({ deleted: true, ...refreshed }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'reset') {
      const key = typeof body.key === 'string' && body.key.trim() ? body.key.trim() : undefined;
      const category =
        typeof body.category === 'string' && body.category.trim()
          ? (body.category.trim() as BuiltinSettingCategory | 'all')
          : undefined;
      const result = await resetSettingsScope({
        key,
        category,
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        note
      });
      const refreshed = await listAdminSettings();
      return NextResponse.json({ ...result, ...refreshed }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'import') {
      const rawSettings = Array.isArray(body.settings) ? body.settings : [];
      if (rawSettings.length === 0) {
        return NextResponse.json({ error: 'Import payload must include a non-empty settings array.' }, { status: 400 });
      }
      if (rawSettings.length > 100) {
        return NextResponse.json({ error: 'Import batch cannot exceed 100 settings.' }, { status: 400 });
      }

      const builtinUpdates: Array<{ key: string; value: unknown }> = [];
      let customCount = 0;

      for (const entry of rawSettings) {
        if (!entry || typeof entry !== 'object') continue;
        const item = entry as Record<string, unknown>;
        const key = String(item.key ?? '').trim();
        if (!key) continue;

        if (item.isBuiltin === false) {
          await upsertCustomSetting({
            key,
            category: typeof item.category === 'string' ? (item.category as SettingCategory) : 'custom',
            valueType: String(item.valueType ?? 'string') as SettingValueType,
            value: item.value,
            descriptionEn: typeof item.descriptionEn === 'string' ? item.descriptionEn : undefined,
            descriptionAr: typeof item.descriptionAr === 'string' ? item.descriptionAr : undefined,
            actorUserId: actor.id,
            actorLabel: actor.displayName,
            note: note ?? 'JSON import'
          });
          customCount += 1;
        } else {
          builtinUpdates.push({ key, value: item.value });
        }
      }

      let batchSummary = { updatedCount: 0, unchangedCount: 0 };
      if (builtinUpdates.length > 0) {
        batchSummary = await updateSettingsBatch({
          updates: builtinUpdates,
          actorUserId: actor.id,
          actorLabel: actor.displayName,
          note: note ?? 'JSON import',
          action: 'import'
        });
      }

      const refreshed = await listAdminSettings();
      return NextResponse.json(
        {
          importedCount: batchSummary.updatedCount + customCount,
          unchangedCount: batchSummary.unchangedCount,
          ...refreshed
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json({ error: `Unknown settings action: ${action}` }, { status: 400 });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Settings operation failed.' },
      { status, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
