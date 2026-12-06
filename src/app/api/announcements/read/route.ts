import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { USE_DB } from '@/lib/db';
import { mockRegion } from '@/lib/announcements/role';
import { ANNOUNCEMENTS_ENABLED } from '@/lib/featureFlags';
import { markRead } from '@/lib/announcements/receipts';

/** Record that the signed-in user confirmed an announcement (feeds the HQ read rate). */
export async function POST(request: NextRequest) {
  if (!ANNOUNCEMENTS_ENABLED) return NextResponse.json({ ok: true });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const body = await request.json().catch(() => null);
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Missing announcement' }, { status: 400 });
  try {
    await markRead(USE_DB && !session.isMock, id, session.id, mockRegion(session));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Failed to record announcement read:', error);
    return NextResponse.json({ error: 'Couldn’t save' }, { status: 500 });
  }
}
