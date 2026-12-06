import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession, getRecordIdsForLocalUser } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { nowLocal } from '@/lib/appTime';
import { isRegionRole } from '@/lib/userRole';
import { normalizeRegionName } from '@/lib/constants';
import { reevaluateRelationStatus, checkDuplicateRelation, normalizeRelationStatus } from '@/lib/relationStatus';

// POST /api/transfer-request/approve
// Approve (or reject) a transfer request
// REGION: can only approve requests in their own region
// HQ: can approve any request
// LOCAL: cannot approve
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role === 'LOCAL') {
      return NextResponse.json({ error: 'You do not have permission to approve transfers' }, { status: 403 });
    }

    const body = await request.json();
    const { requestId, action, decisionComment = '' } = body;

    if (!requestId || !action) {
      return NextResponse.json({ error: 'Missing required parameters' }, { status: 400 });
    }
    if (action !== 'approve' && action !== 'reject') {
      return NextResponse.json({ error: 'action must be approve or reject' }, { status: 400 });
    }

    const req = await prisma.transferRequest.findUnique({ where: { id: String(requestId) } });
    if (!req) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
    if (req.status !== 'pending') {
      return NextResponse.json({ error: 'This request has already been processed and cannot be approved again' }, { status: 400 });
    }

    // REGION can only approve requests in their own region
    if (isRegionRole(user.role) && normalizeRegionName(req.region) !== normalizeRegionName(user.effectiveRegion)) {
      return NextResponse.json({ error: 'You cannot approve requests from other regions' }, { status: 403 });
    }

    const now = nowLocal();

    if (action === 'approve') {
      const regionFilter = (req.region && req.region !== 'ALL') ? req.region : undefined;
      const transferredCount = await executeTransfer(
        req.fromUserId,  // String UID
        req.toUserId,    // String UID
        regionFilter,
      );

      await prisma.transferRequest.update({
        where: { id: req.id },
        data: {
          status: 'approved',
          approvedByUserId: user.id,
          approvedAt: now,
          decisionComment: String(decisionComment),
          transferredCount,
        },
      });

      return NextResponse.json({ message: `Approved: ${transferredCount} records transferred` });
    }

    // reject
    await prisma.transferRequest.update({
      where: { id: req.id },
      data: {
        status: 'rejected',
        approvedByUserId: user.id,
        approvedAt: now,
        decisionComment: String(decisionComment),
      },
    });

    return NextResponse.json({ message: 'Transfer rejected' });
  } catch (error) {
    console.error('Failed to approve transfer request:', error);
    return NextResponse.json({ error: 'Operation failed: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}

// Run the transfer: replace the UID in the comma-separated owner/maintainer/filler UID lists UID
async function executeTransfer(
  fromUserId: string,
  toUserId: string,
  region?: string,
): Promise<number> {
  const fromUser = await prisma.user.findUnique({ where: { id: fromUserId } });
  const toUser   = await prisma.user.findUnique({ where: { id: toUserId } });
  if (!fromUser || !toUser) return 0;

  const effectiveRegion = region ?? fromUser.region;
  const recordIds = await getRecordIdsForLocalUser(fromUserId, effectiveRegion);
  if (recordIds.length === 0) return 0;

  const toDisplayName = toUser.displayName || toUserId;
  const fromDisplayName = fromUser.displayName || fromUserId;

  // Replace the UID in owner / MaintainerID / FillerID record by record, and update the name columns too
  for (const recordId of recordIds) {
    await prisma.$executeRaw`
      UPDATE prm_records SET
        owner           = TRIM(BOTH ',' FROM REPLACE(CONCAT(',', owner,           ','), CONCAT(',', ${fromUserId}, ','), CONCAT(',', ${toUserId}, ','))),
        \`MaintainerID\` = TRIM(BOTH ',' FROM REPLACE(CONCAT(',', \`MaintainerID\`, ','), CONCAT(',', ${fromUserId}, ','), CONCAT(',', ${toUserId}, ','))),
        \`FillerID\`      = TRIM(BOTH ',' FROM REPLACE(CONCAT(',', \`FillerID\`,     ','), CONCAT(',', ${fromUserId}, ','), CONCAT(',', ${toUserId}, ','))),
        \`MaintainerName\` = TRIM(' / ' FROM REPLACE(CONCAT(' / ', \`MaintainerName\`, ' / '), CONCAT(' / ', ${fromDisplayName}, ' / '), CONCAT(' / ', ${toDisplayName}, ' / '))),
        \`FillerName\`     = TRIM(' / ' FROM REPLACE(CONCAT(' / ', \`FillerName\`,     ' / '), CONCAT(' / ', ${fromDisplayName}, ' / '), CONCAT(' / ', ${toDisplayName}, ' / ')))
      WHERE id = ${recordId}
    `;
  }

  // The transfer replaced owners/fillers, which changes the basis for "Owner Inactive", so relationStatus must be recomputed.
  // Nothing else corrects it later: without this, a relationship handed to an active colleague would stay "Owner Inactive" forever.
  await refreshRelationStatusForRecords(recordIds);

  return recordIds.length;
}

/** Recompute and write back relationStatus record by record by id (UPDATE only when it actually changes) */
async function refreshRelationStatusForRecords(recordIds: number[]): Promise<void> {
  for (const recordId of recordIds) {
    try {
      const rec = await prisma.prmRecord.findUnique({
        where: { id: recordId },
        select: {
          id: true, stakeholderType: true, maintainer: true, filler: true,
          region: true, city: true, orgName: true, department: true,
          contactTitle: true, contactName: true, contactInfo: true, priority: true,
          relationStatus: true,
        },
      });
      if (!rec) continue;

      const isDuplicate = await checkDuplicateRelation(prisma, {
        region: rec.region,
        orgName: rec.orgName,
        department: rec.department,
        contactTitle: rec.contactTitle,
        contactName: rec.contactName,
      }, rec.id);

      const newStatus = await reevaluateRelationStatus(prisma, {
        stakeholderType: rec.stakeholderType,
        maintainer: rec.maintainer,
        filler: rec.filler,
        region: rec.region,
        city: rec.city,
        orgName: rec.orgName,
        department: rec.department,
        contactTitle: rec.contactTitle,
        contactName: rec.contactName,
        contactInfo: rec.contactInfo,
        priority: rec.priority,
      }, { isDuplicate });

      if (newStatus !== normalizeRelationStatus(rec.relationStatus)) {
        await prisma.prmRecord.update({ where: { id: rec.id }, data: { relationStatus: newStatus } });
      }
    } catch (error) {
      // A single failed recompute should not roll back the whole transfer approval: the transfer itself already succeeded.
      console.error(`Failed to recompute relationStatus after transfer recordId=${recordId}:`, error);
    }
  }
}
