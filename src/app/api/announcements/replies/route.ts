import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { USE_DB } from '@/lib/db';
import { effectiveRole, mockRegion } from '@/lib/announcements/role';
import { ANNOUNCEMENTS_ENABLED } from '@/lib/featureFlags';
import { addReply, answerReply, listReplies } from '@/lib/announcements/receipts';

/** HQ: every reply from regions. */
export async function GET(request: NextRequest) {
  if (!ANNOUNCEMENTS_ENABLED) return NextResponse.json([]);
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (effectiveRole(session, request) !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  try {
    return NextResponse.json(await listReplies(USE_DB && !session.isMock));
  } catch (error) {
    console.error('Failed to load replies:', error);
    return NextResponse.json({ error: 'Couldn’t load replies' }, { status: 500 });
  }
}

/** Region / office users: reply to an announcement from HQ. */
export async function POST(request: NextRequest) {
  if (!ANNOUNCEMENTS_ENABLED) return NextResponse.json({ error: 'Announcements are turned off' }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (effectiveRole(session, request) === 'HQ') return NextResponse.json({ error: 'HQ answers from the Announcements page' }, { status: 403 });
  const body = await request.json().catch(() => null);
  const announcementId = Number(body?.announcementId);
  const content = String(body?.content || '').trim();
  if (!Number.isInteger(announcementId) || announcementId <= 0 || !content) return NextResponse.json({ error: 'Write a message first' }, { status: 400 });
  try {
    await addReply(USE_DB && !session.isMock, { announcementId, userId: session.id, userName: session.displayName, region: mockRegion(session), content: content.slice(0, 2000) });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Failed to save reply:', error);
    return NextResponse.json({ error: 'Couldn’t send' }, { status: 500 });
  }
}

/** HQ: answer (or dismiss) a reply. */
export async function PATCH(request: NextRequest) {
  if (!ANNOUNCEMENTS_ENABLED) return NextResponse.json({ error: 'Announcements are turned off' }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (effectiveRole(session, request) !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const body = await request.json().catch(() => null);
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Missing reply' }, { status: 400 });
  try {
    await answerReply(USE_DB && !session.isMock, id, String(body?.answer || '').trim().slice(0, 2000));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Failed to answer reply:', error);
    return NextResponse.json({ error: 'Couldn’t save' }, { status: 500 });
  }
}
