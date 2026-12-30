import { NextResponse } from 'next/server';
import { loginReviewer } from '@/lib/qke-auth';
import { setSessionCookie, verifySameOriginMutation } from '@/lib/qke-session-cookie';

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

  const input = body as { email?: unknown; password?: unknown } | null;
  if (
    !input ||
    typeof input.email !== 'string' ||
    input.email.length > 320 ||
    typeof input.password !== 'string' ||
    input.password.length > 1024
  ) {
    return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
  }

  try {
    const userAgent = request.headers.get('user-agent') ?? undefined;
    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';
    const data = await loginReviewer(input.email, input.password, userAgent, ipAddress);
    const response = NextResponse.json(
      { reviewer: data.reviewer },
      { headers: { 'Cache-Control': 'no-store' } }
    );
    setSessionCookie(response, data.accessToken, request);
    return response;
  } catch (error) {
    const status = (error as { status?: number })?.status ?? 500;
    const message = status === 429
      ? 'Too many attempts. Try again later.'
      : status === 401
        ? 'Invalid email or password.'
        : 'Authentication failed.';
    return NextResponse.json({ error: message }, { status });
  }
}
