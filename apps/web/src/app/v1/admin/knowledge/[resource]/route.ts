import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import {
  createKnowledgeItem,
  getKnowledgeSummary,
  isKnowledgeResource,
  listKnowledgeItems,
  listQulDatasets,
  requireKnowledgeAdmin
} from '@/lib/qke-qul-knowledge';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ resource: string }> }
) {
  const auth = await requireKnowledgeAdmin(request);
  if ('error' in auth) return auth.error;
  const { resource } = await context.params;
  if (resource === 'datasets') {
    const [summary, datasets] = await Promise.all([getKnowledgeSummary(), listQulDatasets()]);
    return NextResponse.json({ summary, datasets }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (!isKnowledgeResource(resource)) {
    return NextResponse.json({ error: 'Unknown knowledge resource.' }, { status: 404 });
  }
  const url = new URL(request.url);
  try {
    const data = await listKnowledgeItems(resource, {
      q: url.searchParams.get('q') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
      divisionType: url.searchParams.get('type') ?? undefined,
      kind: url.searchParams.get('kind') ?? undefined,
      limit: Number(url.searchParams.get('limit') ?? 25),
      offset: Number(url.searchParams.get('offset') ?? 0),
      publicOnly: false
    });
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load resource records.' }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ resource: string }> }
) {
  const auth = await requireKnowledgeAdmin(request);
  if ('error' in auth) return auth.error;
  const { resource } = await context.params;
  if (!isKnowledgeResource(resource)) {
    return NextResponse.json({ error: 'Unknown knowledge resource.' }, { status: 404 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  try {
    const result = await createKnowledgeItem(resource, body, auth.user.displayName);
    return NextResponse.json({ ok: true, ...result }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message ?? 'Validation failed.' }, { status: 400 });
    }
    const msg = err instanceof Error ? err.message : 'Could not create record.';
    const status = /unique|constraint/i.test(msg) ? 409 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
