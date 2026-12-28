import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { needsInitialSetup } from '@/lib/qke-auth';
import { getPublicSettingsSummary } from '@/lib/qke-settings';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = getDb();
    const ok = await db.health();
    const [needsSetup, summary] = await Promise.all([
      ok ? needsInitialSetup() : Promise.resolve(false),
      ok ? getPublicSettingsSummary() : Promise.resolve(null)
    ]);
    return NextResponse.json(
      {
        status: ok ? 'ok' : 'degraded',
        driver: db.driver,
        needsSetup,
        maintenanceMode: summary?.maintenanceMode ?? false,
        maintenanceBannerEn: summary?.maintenanceBannerEn ?? '',
        maintenanceBannerAr: summary?.maintenanceBannerAr ?? ''
      },
      { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[qke-health]', error instanceof Error ? `${error.name}: ${error.message}` : String(error));
    return NextResponse.json(
      { status: 'error', error: 'Database unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
