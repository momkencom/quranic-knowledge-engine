import { NextResponse } from 'next/server';
import { getPublicTopicDetail } from '@/lib/qke-qul-knowledge';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const url = new URL(request.url);
  const offset = Number(url.searchParams.get('offset') ?? 0);
  const limit = Number(url.searchParams.get('limit') ?? 24);

  try {
    const detail = await getPublicTopicDetail(decodeURIComponent(id), {
      verseOffset: Number.isFinite(offset) ? offset : 0,
      verseLimit: Number.isFinite(limit) ? limit : 24
    });
    if (!detail) {
      return NextResponse.json({ error: 'Topic not found.' }, { status: 404 });
    }
    return NextResponse.json(detail, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load topic details.' }, { status: 500 });
  }
}
