import { NextResponse } from 'next/server';
import { getKnowledgeSummary } from '@/lib/qke-qul-knowledge';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const summary = await getKnowledgeSummary();
    return NextResponse.json(summary, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load knowledge summary.' }, { status: 500 });
  }
}
