import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getRecordIdsForLocalUser, getSession } from '@/lib/auth';
import { notifyRegionManagers } from '@/lib/notify';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { createMockDeleteRequest } from '@/lib/mock/runtimeStore';
import { normalizeRegionName, isHqRegion } from '@/lib/constants';

// POST /api/delete-request - local user submits a delete request
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    const body = await request.json();
    const req = createMockDeleteRequest(Number(body.recordId), String(body.reason || ''));
    if (!req) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    return NextResponse.json({ success: true, data: req }, { status: 201 });
  }
  if (!USE_DB) return dbUnavailable();
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'LOCAL') {
      return NextResponse.json({ error: 'Not allowed: only local users can request deletion' }, { status: 403 });
    }

    const body = await request.json();
    const { recordId, reason = '' } = body;

    if (!recordId) {
      return NextResponse.json({ error: 'Missing parameter: recordId is required' }, { status: 400 });
    }

    const record = await prisma.prmRecord.findUnique({ where: { id: recordId } });
    if (!record || record.isDeleted) {
      return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    }
    // HQ relationships skip approval: there is no region approver, so the request would hang forever and nobody would be notified.
    if (isHqRegion(record.region)) {
      return NextResponse.json(
        { error: 'HQ relationships cannot be deleted. If you really need to delete one, contact HQ' },
        { status: 400 },
      );
    }
    // Permission check matches the list's visible scope: records in your level-2 org (ownerOrgId = currentOrgId) can be requested for deletion;
    // records where you are a maintainer/filler are also allowed (old data may store an employee ID or a domain account, so both are tried).
    const inOwnOrg = user.currentOrgId != null && record.ownerOrgId === user.currentOrgId;
    if (!inOwnOrg) {
      const identifiers = Array.from(new Set([user.id, user.username].filter(Boolean)));
      const accessibleRecordIds = new Set(
        (await Promise.all(identifiers.map((uid) => getRecordIdsForLocalUser(uid, user.effectiveRegion)))).flat(),
      );
      if (!accessibleRecordIds.has(Number(recordId))) {
        return NextResponse.json({ error: 'You cannot submit requests for this record' }, { status: 403 });
      }
    }

    // Check for an existing pending delete request
    const existing = await prisma.deleteRequest.findFirst({
      where: { recordId, status: 'pending' },
    });
    if (existing) {
      return NextResponse.json({ error: 'This record already has a pending delete request' }, { status: 400 });
    }

    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });

    // Approval follows the record's region (a LOCAL user's own region may be empty, so following the record routes it to an approver)
    const requestRegion = normalizeRegionName(record.region || user.effectiveRegion || '');

    const req = await prisma.deleteRequest.create({
      data: {
        recordId,
        requestedByUserId: user.id,  // String UID
        region: requestRegion,
        localOffice: dbUser?.localOffice || '',
        reason: String(reason || ''),
        decisionComment: '',
        status: 'pending',
      },
    });

    // Notify region admins (the title uses a fixed format so it is searchable)
    const notifyTitle = `[${requestRegion}]-[${user.displayName}]-Delete-[${record.orgName}]-[${record.contactName}]`;
    await notifyRegionManagers(
      requestRegion,
      notifyTitle,
      `${dbUser?.localOffice || requestRegion} | ${user.displayName} requested to delete "${record.orgName}" "${record.contactTitle || ''}" "${record.contactName}". Please handle it in the task center.`,
      `/approvals`,
    );

    return NextResponse.json({ success: true, data: req }, { status: 201 });
  } catch (error) {
    console.error('Failed to create delete request:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t create delete request', error) }, { status: 500 });
  }
}
