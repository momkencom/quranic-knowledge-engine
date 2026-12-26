import { NextResponse } from 'next/server';
import { getKnowledgeSummary, listQulDatasets, requireKnowledgeAdmin } from '@/lib/qke-qul-knowledge';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireKnowledgeAdmin(request);
  if ('error' in auth) return auth.error;
  try {
    const [summary, datasets] = await Promise.all([getKnowledgeSummary(), listQulDatasets()]);
    return NextResponse.json({ summary, datasets }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load QUL datasets.' }, { status: 500 });
  }
}
