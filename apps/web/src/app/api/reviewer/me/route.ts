import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { authenticateSessionToken } from '@/lib/qke-auth';

export const dynamic = 'force-dynamic';

const COOKIE = 'qke_reviewer_session';

export async function GET() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

  try {
    const reviewer = await authenticateSessionToken(token);
    if (!reviewer) return NextResponse.json({ error: 'Session expired.' }, { status: 401 });
    return NextResponse.json({ reviewer }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Authentication check failed.' }, { status: 500 });
  }
}
