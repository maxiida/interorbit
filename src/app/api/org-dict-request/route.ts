import { buildMockOrgDictRequests } from '@/lib/mock/orgRequests';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { notifyHQUsers } from '@/lib/notify';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { getRegionNameVariants, normalizeRegionName } from '@/lib/constants';
import { isRegionRole } from '@/lib/userRole';

function buildReadableOrgDictRequestWhere(user: { role: string; effectiveRegion?: string | null }) {
  if (user.role === 'HQ') return {};
  if (!isRegionRole(user.role)) return { id: '__forbidden__' };

  const regionValues = getRegionNameVariants(user.effectiveRegion);
  return regionValues.length > 0
    ? { region: { in: regionValues } }
    : { id: '__no_visible_org_dict_requests__' };
}

// POST /api/org-dict-request - REGION submits a level-2 org change request
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (!isRegionRole(user.role)) {
      return NextResponse.json({ error: 'Only region admins can submit level-2 org change requests' }, { status: 403 });
    }

    const body = await request.json();
    const type = String(body.type || '').trim();
    if (!['create', 'update', 'delete'].includes(type)) {
      return NextResponse.json({ error: 'type must be create/update/delete' }, { status: 400 });
    }

    const region = normalizeRegionName(String(body.region || '').trim());
    if (!region) return NextResponse.json({ error: 'Region is required' }, { status: 400 });
    if (region !== normalizeRegionName(user.effectiveRegion)) {
      return NextResponse.json({ error: 'You can only request changes to level-2 orgs in your own region' }, { status: 403 });
    }

    const orgName = String(body.orgName || '').trim();
    const reason = String(body.reason || '').trim();
    if (!reason) return NextResponse.json({ error: 'A reason for the change is required' }, { status: 400 });

    let orgDictId: number | null = null;
    const changes: Record<string, unknown> = {};

    if (type === 'create') {
      if (!orgName) return NextResponse.json({ error: 'An org name is required when creating' }, { status: 400 });
      const existing = await prisma.orgDict.findFirst({
        where: { region, orgName, isActive: true },
      });
      if (existing) {
        return NextResponse.json({ error: 'An active org with the same name already exists in this region' }, { status: 409 });
      }
    } else {
      orgDictId = Number(body.orgDictId);
      if (!orgDictId || isNaN(orgDictId)) {
        return NextResponse.json({ error: 'Editing/deactivating requires an orgDictId' }, { status: 400 });
      }
      const existing = await prisma.orgDict.findUnique({ where: { id: orgDictId } });
      if (!existing) return NextResponse.json({ error: 'Level-2 org not found' }, { status: 404 });
      if (existing.region !== region) {
        return NextResponse.json({ error: 'You can only request changes to level-2 orgs in your own region' }, { status: 403 });
      }

      if (type === 'update') {
        if (typeof body.newOrgName === 'string' && body.newOrgName.trim()) {
          changes.orgName = body.newOrgName.trim();
        }
        if (typeof body.sortOrder === 'number') {
          changes.sortOrder = body.sortOrder;
        }
        if (Object.keys(changes).length === 0) {
          return NextResponse.json({ error: 'An edit request needs at least one changed field' }, { status: 400 });
        }
      }
      // delete requests need no extra changes
    }

    // Check for a duplicate pending request
    const pendingWhere: Record<string, unknown> = {
      region, type, status: 'pending',
    };
    if (orgDictId) pendingWhere.orgDictId = orgDictId;
    if (type === 'create') pendingWhere.orgName = orgName;
    const pendingExists = await prisma.orgDictRequest.findFirst({ where: pendingWhere });
    if (pendingExists) {
      return NextResponse.json({ error: 'An identical request is already pending. Please wait for the decision' }, { status: 409 });
    }

    const req = await prisma.orgDictRequest.create({
      data: {
        type,
        region,
        orgDictId,
        orgName: type === 'create' ? orgName : '',
        changes: JSON.stringify(changes),
        reason,
        requestedByUserId: user.id,
        decisionComment: '',
        status: 'pending',
      },
    });

    const typeLabel = type === 'create' ? 'create' : type === 'update' ? 'edit' : 'deactivate';
    const targetName = type === 'create' ? orgName : (await prisma.orgDict.findUnique({ where: { id: orgDictId! } }))?.orgName || '';
    await notifyHQUsers(
      `[${region}]-${user.displayName}-${typeLabel} level-2 org-[${targetName}]`,
      `${region} | ${user.displayName} requested to ${typeLabel} level-2 org "${targetName}". Reason: ${reason}. Please handle it in the task center.`,
      '/approvals',
    );

    return NextResponse.json({ success: true, data: req }, { status: 201 });
  } catch (error) {
    console.error('Failed to create level-2 org change request:', error);
    return NextResponse.json({ error: 'Couldn’t create request: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}

// GET /api/org-dict-request - list level-2 org change requests
export async function GET(request: NextRequest) {
  if (!USE_DB) {
    const session = await getSession();
    const status = request.nextUrl.searchParams.get('status') || '';
    return NextResponse.json(buildMockOrgDictRequests()
      .filter((item) => !status || item.status === status)
      .filter((item) => session?.role === 'HQ' || item.region === session?.effectiveRegion));
  }
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ' && !isRegionRole(user.role)) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    const statusFilter = request.nextUrl.searchParams.get('status') || '';
    const where: Record<string, unknown> = buildReadableOrgDictRequestWhere(user);
    if (statusFilter) where.status = statusFilter;

    const items = await prisma.orgDictRequest.findMany({
      where,
      include: {
        orgDict: { select: { id: true, orgName: true, region: true, isActive: true } },
        requestedBy: { select: { id: true, displayName: true, region: true } },
        approvedBy: { select: { id: true, displayName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(items);
  } catch (error) {
    console.error('Failed to list level-2 org change requests:', error);
    return NextResponse.json({ error: 'Query failed: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}
