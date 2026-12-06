import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB } from '@/lib/db';
import { effectiveRole, mockRegion } from '@/lib/announcements/role';
import { ANNOUNCEMENTS_ENABLED } from '@/lib/featureFlags';
import { buildStats } from '@/lib/announcements/receipts';
import { buildTaskCenterMockAnnouncements } from '@/lib/mock/taskCenter';
import { MOCK_SIM_REGION } from '@/lib/mockRole';

/** HQ only: read counts per announcement, read rate per region, replies waiting. */
export async function GET(request: NextRequest) {
  if (!ANNOUNCEMENTS_ENABLED) return NextResponse.json({ items: [], rateByRegion: {}, unreadReplies: 0 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (effectiveRole(session, request) !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  try {
    const db = USE_DB && !session.isMock;
    let targets: { id: number; regions: string[] }[];
    if (!db) {
      targets = buildTaskCenterMockAnnouncements(MOCK_SIM_REGION).map((item) => ({ id: item.id, regions: [] }));
    } else {
      // @ts-ignore
      const rows = await prisma.announcement.findMany({ where: { isActive: true, status: 'published' }, select: { id: true, targetRegion: true }, orderBy: { createdAt: 'desc' }, take: 100 });
      targets = rows.map((r: any) => ({ id: r.id, regions: String(r.targetRegion || '').split(',').map((x: string) => x.trim()).filter(Boolean) }));
    }
    return NextResponse.json(await buildStats(db, targets));
  } catch (error) {
    console.error('Failed to build announcement stats:', error);
    return NextResponse.json({ error: 'Couldn’t load announcement stats' }, { status: 500 });
  }
}
