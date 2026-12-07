import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB, demoSessionForbidden } from '@/lib/db';
import { getRegionNameVariants, normalizeRegionName } from '@/lib/constants';

// GET /api/org-region-mappings
// HQ: query all; REGION / LOCAL: own region only
export async function GET(request: NextRequest) {
  if (!USE_DB) return NextResponse.json([]);

  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const searchParams = request.nextUrl.searchParams;
    const keyword = (searchParams.get('keyword') || '').trim();
    const regionParam = normalizeRegionName(searchParams.get('region') || '');
    const isActiveParam = (searchParams.get('isActive') || '').trim();

    const where: Record<string, unknown> = {};

    if (isActiveParam === 'true') where.isActive = true;
    else if (isActiveParam === 'false') where.isActive = false;
    else where.isActive = true;

    if (user.role === 'HQ') {
      if (regionParam) where.region = { in: getRegionNameVariants(regionParam) };
    } else {
      where.region = { in: getRegionNameVariants(user.effectiveRegion) };
    }

    if (keyword) {
      where.OR = [
        { code: { contains: keyword } },
        { orgName: { contains: keyword } },
        { region: { contains: keyword } },
      ];
    }

    const items = await prisma.orgRegionMapping.findMany({
      where,
      select: {
        id: true,
        code: true,
        orgName: true,
        regionCode: true,
        region: true,
        sourceSystem: true,
        sourceUpdatedAt: true,
        lastSyncedAt: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [
        { region: 'asc' },
        { orgName: 'asc' },
        { code: 'asc' },
      ],
    });

    return NextResponse.json(items);
  } catch (error) {
    console.error('Failed to query org-to-region mappings:', error);
    return NextResponse.json({ error: publicErrorMessage('Query failed', error) }, { status: 500 });
  }
}
