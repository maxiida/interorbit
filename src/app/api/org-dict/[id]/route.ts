import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { isRegionRole } from '@/lib/userRole';

type RouteContext = { params: Promise<{ id: string }> };

// PATCH /api/org-dict/[id] - HQ edits a level-2 org (name, order, active state)
export async function PATCH(request: NextRequest, context: RouteContext) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (isRegionRole(user.role)) {
      return NextResponse.json({ error: 'Region admins should submit an org edit through "Request change"; it takes effect after HQ approves' }, { status: 403 });
    }
    if (user.role !== 'HQ') {
      return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
    }

    const { id: idStr } = await context.params;
    const id = Number(idStr);
    if (!id || isNaN(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });

    const existing = await prisma.orgDict.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: 'Level-2 org not found' }, { status: 404 });

    const body = await request.json();
    const data: Record<string, unknown> = {};

    if (typeof body.orgName === 'string') {
      const orgName = body.orgName.trim();
      if (!orgName) return NextResponse.json({ error: 'Name is required' }, { status: 400 });
      data.orgName = orgName;
    }
    if (typeof body.sortOrder === 'number') {
      data.sortOrder = body.sortOrder;
    }
    if (typeof body.isActive === 'boolean') {
      // When deactivating, check for linked records
      if (!body.isActive && existing.isActive) {
        const refCount = await prisma.prmRecord.count({ where: { ownerOrgId: id, isDeleted: false } });
        if (refCount > 0) {
          return NextResponse.json(
            { error: `This org still has ${refCount} relationship records and cannot be deactivated` },
            { status: 409 },
          );
        }
      }
      data.isActive = body.isActive;
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'No fields to update' }, { status: 400 });
    }

    const updated = await prisma.orgDict.update({
      where: { id },
      data,
      select: { id: true, region: true, orgName: true, sortOrder: true, isActive: true },
    });

    return NextResponse.json(updated);
  } catch (error: any) {
    if (error?.code === 'P2002') {
      return NextResponse.json({ error: 'An org with the same name already exists in this region' }, { status: 409 });
    }
    console.error('Failed to edit level-2 org:', error);
    return NextResponse.json({ error: 'Couldn’t save changes: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}

// DELETE /api/org-dict/[id] - HQ deactivates (soft-deletes) a level-2 org
export async function DELETE(_request: NextRequest, context: RouteContext) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (isRegionRole(user.role)) {
      return NextResponse.json({ error: 'Region admins should submit a deactivation through "Request change"; it takes effect after HQ approves' }, { status: 403 });
    }
    if (user.role !== 'HQ') {
      return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
    }

    const { id: idStr } = await context.params;
    const id = Number(idStr);
    if (!id || isNaN(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });

    const existing = await prisma.orgDict.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: 'Level-2 org not found' }, { status: 404 });
    if (!existing.isActive) return NextResponse.json({ error: 'This org is already deactivated' }, { status: 400 });

    const refCount = await prisma.prmRecord.count({ where: { ownerOrgId: id, isDeleted: false } });
    if (refCount > 0) {
      return NextResponse.json(
        { error: `This org still has ${refCount} relationship records and cannot be deactivated` },
        { status: 409 },
      );
    }

    const updated = await prisma.orgDict.update({
      where: { id },
      data: { isActive: false },
      select: { id: true, region: true, orgName: true, sortOrder: true, isActive: true },
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Failed to deactivate level-2 org:', error);
    return NextResponse.json({ error: 'Deactivation failed: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}
