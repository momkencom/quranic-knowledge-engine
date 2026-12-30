import { NextResponse } from 'next/server';
import { claimInitialAdmin, needsInitialSetup } from '@/lib/qke-auth';
import { setSessionCookie, verifySameOriginMutation } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return NextResponse.json(
      { needsSetup: await needsInitialSetup() },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Unable to check setup status.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!verifySameOriginMutation(request)) {
    return NextResponse.json({ error: 'Cross-origin request denied.' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const input = body as { email?: unknown; displayName?: unknown; password?: unknown } | null;
  if (
    !input ||
    typeof input.email !== 'string' ||
    typeof input.displayName !== 'string' ||
    typeof input.password !== 'string'
  ) {
    return NextResponse.json({ error: 'Email, display name, and password are required.' }, { status: 400 });
  }

  try {
    const data = await claimInitialAdmin(input.email, input.displayName, input.password);
    const response = NextResponse.json(
      { reviewer: data.reviewer },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
    setSessionCookie(response, data.accessToken, request);
    return response;
  } catch (error) {
    const status = (error as { status?: number })?.status ?? 500;
    const message = status < 500 && error instanceof Error ? error.message : 'Initial setup failed.';
    return NextResponse.json({ error: message }, { status });
  }
}
