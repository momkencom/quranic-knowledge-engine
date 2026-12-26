import { NextResponse } from 'next/server';
import { createPluginBundleZipResponse } from '@/lib/mcp-plugin-zip';
import { authenticateBearer } from '@/lib/qke-auth';
import { canManageMcp } from '@/lib/qke-mcp-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const reviewer = await authenticateBearer(request);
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
