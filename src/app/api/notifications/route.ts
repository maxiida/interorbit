import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';

// GET /api/notifications - get the current user's notifications
export async function GET(request: NextRequest) {
  if (!USE_DB) return NextResponse.json({ notifications: [], unreadCount: 0 });
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const onlyUnread = request.nextUrl.searchParams.get('unread') === '1';

    const notifications = await prisma.notification.findMany({
      where: { userId: user.id, ...(onlyUnread ? { isRead: false } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const unreadCount = await prisma.notification.count({
      where: { userId: user.id, isRead: false },
    });

    return NextResponse.json({ notifications, unreadCount });
  } catch (error) {
    console.error('Failed to load notifications:', error);
    return NextResponse.json({ error: 'Couldn’t load notifications: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}

// PATCH /api/notifications - mark as read
export async function PATCH(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const body = await request.json();
    const { ids, all } = body; // ids: number[] | all: true

    if (all) {
      await prisma.notification.updateMany({
        where: { userId: user.id, isRead: false },
        data: { isRead: true },
      });
    } else if (Array.isArray(ids) && ids.length > 0) {
      await prisma.notification.updateMany({
        where: { userId: user.id, id: { in: ids } },
        data: { isRead: true },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to mark notifications:', error);
    return NextResponse.json({ error: 'Operation failed: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}
