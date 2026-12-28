import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import {
  deleteKnowledgeItem,
  getKnowledgeItem,
  isKnowledgeResource,
  requireKnowledgeAdmin,
  updateKnowledgeItem
} from '@/lib/qke-qul-knowledge';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ resource: string; id: string }> }
) {
  const auth = await requireKnowledgeAdmin(request);
  if ('error' in auth) return auth.error;
  const { resource, id } = await context.params;
  if (!isKnowledgeResource(resource)) {
    return NextResponse.json({ error: 'Unknown knowledge resource.' }, { status: 404 });
  }
  try {
    const item = await getKnowledgeItem(resource, id);
    if (!item) return NextResponse.json({ error: 'Record not found.' }, { status: 404 });
    return NextResponse.json({ item }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load record.' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ resource: string; id: string }> }
) {
  const auth = await requireKnowledgeAdmin(request);
  if ('error' in auth) return auth.error;
  const { resource, id } = await context.params;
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
    const res = await updateKnowledgeItem(resource, id, body, auth.user.displayName);
    if (!res.updated) return NextResponse.json({ error: 'Record not found.' }, { status: 404 });
    return NextResponse.json({ ok: true, id }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message ?? 'Validation failed.' }, { status: 400 });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Update failed.' }, { status: 400 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ resource: string; id: string }> }
) {
  const auth = await requireKnowledgeAdmin(request);
  if ('error' in auth) return auth.error;
  const { resource, id } = await context.params;
  if (!isKnowledgeResource(resource)) {
    return NextResponse.json({ error: 'Unknown knowledge resource.' }, { status: 404 });
  }
  try {
    const res = await deleteKnowledgeItem(resource, id);
    if (!res.deleted) return NextResponse.json({ error: 'Record not found.' }, { status: 404 });
    return NextResponse.json({ ok: true, id }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not delete record.' }, { status: 500 });
  }
}
