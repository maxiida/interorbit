import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { searchMdmEmployee, isMdmConfigured } from '@/lib/mdm';
import { USE_DB, demoSessionForbidden } from '@/lib/db';
import prisma from '@/lib/prisma';
import { isRegionRole } from '@/lib/userRole';

// GET /api/members/mdm-search?q=<keyword>
// MDM employee search, only for the "add user / refresh user profile" flows.
// Only HQ / REGION roles can access it.
export async function GET(request: NextRequest) {
  const user = await getSession();
  if (USE_DB && user?.isMock) return demoSessionForbidden();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (user.role !== 'HQ' && !isRegionRole(user.role)) {
    return NextResponse.json({ error: 'You do not have access to the MDM search endpoint' }, { status: 403 });
  }

  const q = (request.nextUrl.searchParams.get('q') ?? '').trim();
  if (!q) return NextResponse.json({ success: true, data: [] });

  if (!isMdmConfigured()) {
    return NextResponse.json(
      { success: false, error: 'The MDM endpoint is not configured. Please contact an administrator' },
      { status: 503 },
    );
  }

  try {
    const data = await searchMdmEmployee(q);
    if (!USE_DB || data.length === 0) {
      return NextResponse.json({ success: true, data });
    }

    const ids = Array.from(new Set(data.map((item) => (item.code || item.id).trim()).filter(Boolean)));
    const users = ids.length === 0
      ? []
      : await prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, role: true, region: true, isActive: true },
      });
    const userMap = new Map(users.map((item) => [item.id, item]));

    return NextResponse.json({
      success: true,
      data: data.map((item) => {
        const key = (item.code || item.id).trim();
        const matched = key ? userMap.get(key) : null;
        return matched
          ? {
            ...item,
            systemAccount: {
              id: matched.id,
              role: matched.role,
              region: matched.region,
              isActive: matched.isActive,
            },
          }
          : item;
      }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('MDM search failed:', message);
    if (message.includes('TimeoutError') || message.includes('timeout')) {
      return NextResponse.json(
        { success: false, error: 'The MDM request timed out. Try again.' },
        { status: 504 },
      );
    }
    return NextResponse.json(
      { success: false, error: 'The MDM request failed. Please check the network' },
      { status: 502 },
    );
  }
}
