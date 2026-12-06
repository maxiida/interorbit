import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { buildTaskCenterMockAnnouncements, buildTaskCenterMockUnpublished } from '@/lib/mock/taskCenter';
import { MOCK_ROLE_COOKIE, MOCK_SIM_REGION, parseMockRole } from '@/lib/mockRole';
import { nowLocal, parseLocalDate } from '@/lib/appTime';
import { isRegionRole } from '@/lib/userRole';
import { ANNOUNCEMENTS_ENABLED } from '@/lib/featureFlags';
import { buildAnnouncementPrismaFilter } from '@/lib/announcementVisibility';

function parsePinnedTitle(rawTitle: string) {
  const title = (rawTitle || '').trim();
  const isPinned = title.startsWith('[Pinned]');
  return {
    isPinned,
    title: isPinned ? title.replace(/^(\[Pinned\])\s*/, '') : title,
  };
}

export async function GET(request: NextRequest) {
  if (!ANNOUNCEMENTS_ENABLED) return NextResponse.json([]);
  const session = await getSession();
  const summaryOnly = request.nextUrl.searchParams.get('summary') === '1';
  if (!USE_DB || session?.isMock) {
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
    const unpublished = buildTaskCenterMockUnpublished();
    if (request.nextUrl.searchParams.get('status') === 'draft') {
      return NextResponse.json(mockRole === 'HQ' ? unpublished.filter((item) => item.status === 'draft') : []);
    }
    const announcements: any[] = buildTaskCenterMockAnnouncements(mockRole === 'HQ' ? '' : MOCK_SIM_REGION);
    // Only HQ sees what is still scheduled
    if (mockRole === 'HQ') announcements.push(...unpublished.filter((item) => item.status === 'scheduled'));
    return NextResponse.json(summaryOnly ? announcements.map((item) => ({ id: item.id })) : announcements);
  }
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const sp = request.nextUrl.searchParams;
    const requestedStatus = sp.get('status');

    const now = nowLocal();
    
    let where: Record<string, any> = { isActive: true };

    if (requestedStatus === 'draft') {
      if (user.role !== 'HQ') return NextResponse.json({ error: 'You do not have permission to view drafts' }, { status: 403 });
      where.status = 'draft';
      where.createdByUserId = user.id;
    } else {
      where.status = { in: ['published', 'scheduled'] };

      // Role / region / scheduling / expiry checks all go through announcementVisibility,
      // so they match the SQL used by the region and level-2 org dashboards (otherwise the red dot and the list would disagree)
      const scope = isRegionRole(user.role)
        ? { roles: ['ALL', 'REGION'], region: user.effectiveRegion }
        : user.role === 'LOCAL'
          ? { roles: ['ALL', 'MA', 'REGION'], region: user.effectiveRegion }
          : {};

      where.AND = buildAnnouncementPrismaFilter({ now, ...scope });
    }

    if (summaryOnly) {
      const announcementIds = await prisma.announcement.findMany({
        where,
        select: { id: true },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });

      return NextResponse.json(announcementIds);
    }

    // @ts-ignore - dynamic prisma model check
    const announcements = await prisma.announcement.findMany({
      where,
      select: {
        id: true,
        title: true,
        content: true,
        priority: true,
        targetRole: true,
        targetRegion: true,
        status: true,
        scheduledAt: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const sorted = announcements
      .map((item) => {
        const parsed = parsePinnedTitle(item.title);
        return {
          ...item,
          title: parsed.title || 'Untitled announcement',
          isPinned: parsed.isPinned,
        };
      })
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return (parseLocalDate(b.createdAt)?.getTime() || 0) - (parseLocalDate(a.createdAt)?.getTime() || 0);
      })
      .slice(0, 20);

    return NextResponse.json(sorted);
  } catch (error) {
    console.error('Failed to load announcements:', error);
    return NextResponse.json({ error: 'Couldn’t load announcements' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  if (!ANNOUNCEMENTS_ENABLED) return NextResponse.json({ error: 'Announcements are turned off' }, { status: 403 });
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') return NextResponse.json({ error: 'You do not have permission to publish announcements' }, { status: 403 });

    const body = await request.json();
    const { id, title, content, priority, targetRegion, status, scheduledAt, expiresAt, isPinned } = body;

    if (!title || !content) {
      return NextResponse.json({ error: 'Title and content are required' }, { status: 400 });
    }

    const normalizedTitle = String(title || '').trim();
    const titleWithoutPinnedFlag = normalizedTitle.replace(/^(\[Pinned\])\s*/, '');
    const finalTitle = isPinned ? `[Pinned] ${titleWithoutPinnedFlag}` : titleWithoutPinnedFlag;

    const data: any = {
      title: finalTitle,
      content,
      priority: ['normal', 'high', 'urgent'].includes(priority) ? priority : 'normal',
      targetRole: targetRegion ? 'REGION' : 'ALL',
      targetRegion: targetRegion || '',
      status: status || 'published',
      scheduledAt: parseLocalDate(scheduledAt),
      expiresAt: parseLocalDate(expiresAt),
      createdByUserId: user.id,
    };

    let result;
    if (id) {
      // @ts-ignore
      result = await prisma.announcement.update({
        where: { id: Number(id) },
        data,
      });
    } else {
      // @ts-ignore
      result = await prisma.announcement.create({ data });
    }

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Failed to publish/update announcement:', error);
    return NextResponse.json({ error: 'Couldn’t process announcement' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  if (!ANNOUNCEMENTS_ENABLED) return NextResponse.json({ error: 'Announcements are turned off' }, { status: 403 });
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') return NextResponse.json({ error: 'You do not have permission to manage announcements' }, { status: 403 });

    const sp = request.nextUrl.searchParams;
    const id = Number(sp.get('id'));

    if (!id) return NextResponse.json({ error: 'Missing parameters' }, { status: 400 });

    // @ts-ignore
    await prisma.announcement.delete({
      where: { id },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to delete announcement:', error);
    return NextResponse.json({ error: 'Couldn’t delete announcement' }, { status: 500 });
  }
}
