import { REGION_LOCAL_OFFICES } from '@/lib/mock/constants';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { getRegionNameVariants, normalizeRegionName } from '@/lib/constants';
import { isRegionRole } from '@/lib/userRole';

// GET /api/org-dict?region=California
// Any signed-in user; returns the active local offices for a region.
// HQ gets all of them when no region is given.
const DEFAULT_ORG_NAMES = [
  'Government Affairs', 'Marketing', 'Sales', 'Customer Service', 'Operations', 'Partnerships',
  'Finance', 'Legal & Compliance', 'Brand & PR', 'Technology', 'Investor Relations', 'Other',
];

export async function GET(request: NextRequest) {
  if (!USE_DB) {
    const zq = request.nextUrl.searchParams.get('region') || '';
    // Demo regions list their own offices so member accounts group under them.
    // HQ is one headquarters, not a region with offices. Ids are unique across regions.
    if (zq === 'HQ') return NextResponse.json([]);
    const regionIndex = Object.keys(REGION_LOCAL_OFFICES).indexOf(zq);
    return NextResponse.json(
      (REGION_LOCAL_OFFICES[zq] || DEFAULT_ORG_NAMES).map((orgName, i) => ({ id: -((regionIndex + 1) * 100 + i + 1), region: zq, orgName, sortOrder: i, isActive: true }))
    );
  }
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const showAll = user.role === 'HQ' && request.nextUrl.searchParams.get('all') === '1';
    const region = normalizeRegionName(request.nextUrl.searchParams.get('region') || '');

    const where: Record<string, unknown> = {};
    if (!showAll) where.isActive = true;
    if (region) {
      where.region = { in: getRegionNameVariants(region) };
    } else if (user.role !== 'HQ') {
      // Non-HQ users without a region default to their own
      where.region = { in: getRegionNameVariants(user.effectiveRegion) };
    }

    const items = await prisma.orgDict.findMany({
      where,
      select: { id: true, region: true, orgName: true, sortOrder: true, isActive: true },
      orderBy: [{ region: 'asc' }, { sortOrder: 'asc' }, { orgName: 'asc' }],
    });

    return NextResponse.json(items);
  } catch (error) {
    console.error('Failed to query the org directory:', error);
    return NextResponse.json({ error: 'Query failed: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}

// POST /api/org-dict — HQ adds or restores a local office for a region
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (isRegionRole(user.role)) {
      return NextResponse.json({ error: 'Region admins should submit a change request to add an office; it takes effect after HQ approval' }, { status: 403 });
    }
    if (user.role !== 'HQ') {
      return NextResponse.json({ error: 'Not permitted' }, { status: 403 });
    }

    const body = await request.json();
    const region = normalizeRegionName(String(body.region || '').trim());
    const orgName = String(body.orgName || '').trim();

    if (!region) return NextResponse.json({ error: 'Region is required' }, { status: 400 });
    if (!orgName) return NextResponse.json({ error: 'Office name is required' }, { status: 400 });

    const existing = await prisma.orgDict.findFirst({
      where: { region, orgName },
      select: { id: true, isActive: true },
    });

    if (existing) {
      if (existing.isActive) {
        return NextResponse.json({ error: 'This office already exists in the region' }, { status: 409 });
      }

      const restored = await prisma.orgDict.update({
        where: { id: existing.id },
        data: { isActive: true },
        select: { id: true, region: true, orgName: true, sortOrder: true, isActive: true },
      });
      return NextResponse.json(restored, { status: 200 });
    }

    const maxSort = await prisma.orgDict.findFirst({
      where: { region },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });

    const created = await prisma.orgDict.create({
      data: {
        region,
        orgName,
        sortOrder: (maxSort?.sortOrder || 0) + 1,
        isActive: true,
      },
      select: { id: true, region: true, orgName: true, sortOrder: true, isActive: true },
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error: any) {
    if (error?.code === 'P2002') {
      return NextResponse.json({ error: 'This office already exists in the region' }, { status: 409 });
    }
    console.error('Failed to create the local office:', error);
    return NextResponse.json({ error: 'Create failed: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}
