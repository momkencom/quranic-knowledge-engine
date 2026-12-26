import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createPluginBundleZipResponse } from '@/lib/mcp-plugin-zip';
import { authenticateBearer, authenticateSessionToken } from '@/lib/qke-auth';
import { canManageMcp } from '@/lib/qke-mcp-access';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const cookieToken = (await cookies()).get(SESSION_COOKIE)?.value;
    const reviewer = cookieToken
      ? await authenticateSessionToken(cookieToken)
      : await authenticateBearer(request);

    if (!reviewer) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (!canManageMcp(reviewer.permissions)) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    return await createPluginBundleZipResponse(request);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Bundle generation failed.' },
      { status: 500 }
    );
  }
}
