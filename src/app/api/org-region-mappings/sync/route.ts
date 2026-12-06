import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { syncOrgRegionMappings } from '@/lib/orgRegionMappings';

// POST /api/org-region-mappings/sync
// HQ manually triggers the org-to-region mapping sync
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();

  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') {
      return NextResponse.json({ error: 'Only HQ can run the org-to-region mapping sync' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const updateDate = String(body?.updateDate || '20180101').trim() || '20180101';

    const result = await syncOrgRegionMappings(updateDate);
    return NextResponse.json({
      message: 'Org-to-region mapping sync complete',
      ...result,
    });
  } catch (error) {
    console.error('Org-to-region mapping sync failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Sync failed' },
      { status: 500 },
    );
  }
}
