import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { nowLocal } from '@/lib/appTime';
import { isRegionRole } from '@/lib/userRole';
import { normalizeRegionName } from '@/lib/constants';
import { transferRelationships } from '@/lib/recordTransfer';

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
    if (error instanceof TransferRejected) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Failed to approve transfer request:', error);
    return NextResponse.json({ error: publicErrorMessage('Operation failed', error) }, { status: 500 });
  }
}

// Run the transfer. A request is always tied to a region; an old one without it falls back to the source user's region.
async function executeTransfer(
  fromUserId: string,
  toUserId: string,
  region?: string,
): Promise<number> {
  const [fromUser, toUser] = await Promise.all([
    prisma.user.findUnique({ where: { id: fromUserId }, select: { region: true } }),
    prisma.user.findUnique({ where: { id: toUserId }, select: { isActive: true } }),
  ]);
  if (!fromUser || !toUser) return 0;
  if (!toUser.isActive) throw new TransferRejected('The new owner’s account is deactivated; reject this request or ask for a new one');

  const effectiveRegion = region ?? fromUser.region;
  if (!effectiveRegion) return 0;
  return transferRelationships(prisma, fromUserId, toUserId, effectiveRegion);
}

class TransferRejected extends Error {}
