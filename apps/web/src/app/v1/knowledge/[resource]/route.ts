import { NextResponse } from 'next/server';
import { isKnowledgeResource, listKnowledgeItems } from '@/lib/qke-qul-knowledge';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ resource: string }> }
) {
  const { resource } = await context.params;
  if (!isKnowledgeResource(resource)) {
    return NextResponse.json({ error: 'Unknown knowledge resource.' }, { status: 404 });
  }
  const url = new URL(request.url);
  try {
    const data = await listKnowledgeItems(resource, {
      q: url.searchParams.get('q') ?? undefined,
      divisionType: url.searchParams.get('type') ?? undefined,
      kind: url.searchParams.get('kind') ?? undefined,
      limit: Number(url.searchParams.get('limit') ?? 24),
      offset: Number(url.searchParams.get('offset') ?? 0),
      publicOnly: true
    });
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not query knowledge resource.' }, { status: 500 });
  }
}
