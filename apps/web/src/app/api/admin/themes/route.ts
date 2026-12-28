import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, verifySameOriginMutation } from '@/lib/qke-session-cookie';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';
async function proxy(method: 'GET' | 'POST', request?: Request) {
  if (method === 'POST' && request && !verifySameOriginMutation(request)) return NextResponse.json({ error: 'Cross-origin request denied.' }, { status: 403 });
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  const headers: Record<string,string> = { Authorization: 'Bearer ' + token };
  let body: string | undefined;
  if (method === 'POST' && request) { headers['Content-Type'] = 'application/json'; body = await request.text(); }
  const url = new URL('/v1/admin/themes', API);
  const status = request ? new URL(request.url).searchParams.get('status') : null;
  if (status) url.searchParams.set('status', status);
  try {
    const upstream = await fetch(url, { method, headers, body, cache: 'no-store' });
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, { status: upstream.status, headers: { 'Cache-Control': 'no-store' } });
  } catch { return NextResponse.json({ error: 'Themes service unavailable.' }, { status: 502 }); }
}
export async function GET(request: Request) { return proxy('GET', request); }
export async function POST(request: Request) { return proxy('POST', request); }
