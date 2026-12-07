import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { notifyRegionManagers } from '@/lib/notify';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { createMockUpdateRequest } from '@/lib/mock/runtimeStore';
import { buildAuditChanges } from '@/lib/auditChanges';
import { isRegionRole } from '@/lib/userRole';
import { normalizeRegionName, isHqRegion } from '@/lib/constants';

// POST /api/update-request - submit an edit request
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    const body = await request.json();
    const req = createMockUpdateRequest(Number(body.recordId), body.changes || {}, String(body.reason || ''));
    if (!req) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    return NextResponse.json({ success: true, data: req }, { status: 201 });
  }
  if (!USE_DB) return dbUnavailable();
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (!['LOCAL', 'REGION', 'HQ'].includes(user.role)) {
      return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
    }

    const body = await request.json();
    const { recordId, changes, reason = '' } = body;

    if (!recordId || !changes) {
      return NextResponse.json({ error: 'Missing parameters: recordId and changes are required' }, { status: 400 });
    }

    const record = await prisma.prmRecord.findUnique({ where: { id: recordId } });
    if (!record || record.isDeleted) {
      return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    }
    // HQ relationships skip approval: there is no region approver, so the request would hang forever and nobody would be notified.
    // Owners/fillers edit them directly instead (see PUT /api/records/[id]).
    if (isHqRegion(record.region)) {
      return NextResponse.json(
        { error: 'HQ relationships need no approval: owners/fillers can edit them directly. If you are not an owner of this relationship, contact its owner' },
        { status: 400 },
      );
    }
    if (user.role === 'LOCAL') {
      // Same as the list's visible scope: records in your office (ownerOrgId = currentOrgId) can have requests submitted;
      // records where you are an owner/filler are also allowed
      const inOwnOrg = user.currentOrgId != null && record.ownerOrgId === user.currentOrgId;
      if (!inOwnOrg) {
        const ownerCheck = await prisma.$queryRaw<{ cnt: number }[]>`
          SELECT COUNT(*) as cnt FROM prm_records
          WHERE id = ${recordId} AND isDeleted = 0
            AND (
              FIND_IN_SET(${user.id}, MaintainerID) > 0
              OR FIND_IN_SET(${user.id}, FillerID) > 0
            )
        `;
        if (!ownerCheck[0] || Number(ownerCheck[0].cnt) === 0) {
          return NextResponse.json({ error: 'You cannot submit requests for this record' }, { status: 403 });
        }
      }
    }
    if (isRegionRole(user.role) && normalizeRegionName(record.region) !== normalizeRegionName(user.effectiveRegion)) {
      return NextResponse.json({ error: 'You cannot submit requests for records in other regions' }, { status: 403 });
    }

    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    // Approval follows the record's region (for REGION submitters both match; a LOCAL user's own region may be empty, so following the record routes it to an approver)
    const requestRegion = normalizeRegionName(record.region || user.effectiveRegion || '');

    const auditChanges = await buildAuditChanges(record as Record<string, unknown>, changes, prisma);

    const req = await prisma.updateRequest.create({
      data: {
        recordId,
        requestedByUserId: user.id,
        region: requestRegion,
        localOffice: dbUser?.localOffice || '',
        changes: JSON.stringify(auditChanges),
        reason: String(reason || ''),
        decisionComment: '',
        status: 'pending',
      },
    });

    // Notify region admins (the title uses a fixed format so it is searchable)
    const notifyTitle = `[${requestRegion}]-[${user.displayName}]-Edit-[${record.orgName}]-[${record.contactName}]`;
    await notifyRegionManagers(
      requestRegion,
      notifyTitle,
      `${dbUser?.localOffice || requestRegion} | ${user.displayName} requested to edit "${record.orgName}" "${record.contactTitle || ''}" "${record.contactName}". Please handle it in the task center.`,
      `/approvals`,
    );

    return NextResponse.json({ success: true, data: req }, { status: 201 });
  } catch (error) {
    console.error('Failed to create edit request:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t create edit request', error) }, { status: 500 });
  }
}
