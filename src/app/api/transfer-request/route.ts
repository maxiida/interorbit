import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { nowLocal } from '@/lib/appTime';
import { isRegionRole } from '@/lib/userRole';
import { normalizeRegionName } from '@/lib/constants';
import { transferRelationships } from '@/lib/recordTransfer';

// POST /api/transfer-request
//
// LOCAL  → create a pending request (fromUser must be yourself)
// REGION → run an in-region transfer directly (logged as auto-approved) OR create a pending request
// HQ         → run a global transfer directly (logged as auto-approved)
//
// Body:
//   fromUserId  number  required
//   toUserId    number  required
//   reason?     string
//   direct?     boolean  REGION only: true = transfer directly, false = submit a request
//   region?     string   HQ only: limit to a region (empty = all regions)
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const body = await request.json();
    const fromUserId = String(body.fromUserId ?? '').trim();
    const toUserId   = String(body.toUserId ?? '').trim();
    const reason     = String(body.reason || '');
    const direct     = Boolean(body.direct);

    if (!fromUserId || !toUserId) {
      return NextResponse.json({ error: 'Specify the source and target users for the transfer' }, { status: 400 });
    }
    if (fromUserId === toUserId) {
      return NextResponse.json({ error: 'Source and target users cannot be the same' }, { status: 400 });
    }

    // Check that the users exist
    const [fromUser, toUser] = await Promise.all([
      prisma.user.findUnique({ where: { id: fromUserId }, select: { id: true, region: true } }),
      prisma.user.findUnique({ where: { id: toUserId },   select: { id: true, region: true, isActive: true } }),
    ]);
    if (!fromUser || !toUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    if (!toUser.isActive) {
      return NextResponse.json({ error: 'The new owner’s account is deactivated; choose an active colleague' }, { status: 400 });
    }

    // ── LOCAL: can only request transfers of your own records ─────────────────────────────
    if (user.role === 'LOCAL') {
      if (fromUserId !== user.id) {
        return NextResponse.json({ error: 'You can only request transfers of your own records' }, { status: 403 });
      }
      const req = await prisma.transferRequest.create({
        data: {
          fromUserId,
          toUserId,
          region: normalizeRegionName(user.effectiveRegion),
          reason,
          decisionComment: '',
          status: 'pending',
          requestedByUserId: user.id,
        },
      });
      return NextResponse.json(req, { status: 201 });
    }

    // ── REGION: own region only ─────────────────────────────────────
    if (isRegionRole(user.role)) {
      const region = normalizeRegionName(user.effectiveRegion);

      if (direct) {
        if (!region) {
          return NextResponse.json({ error: 'Your account has no region, so it cannot transfer records' }, { status: 403 });
        }
        const count = await transferRelationships(prisma, fromUserId, toUserId, region);
        await prisma.transferRequest.create({
          data: {
            fromUserId, toUserId, region, reason,
            status: 'approved',
            requestedByUserId: user.id,
            approvedByUserId: user.id,
            approvedAt: nowLocal(),
            decisionComment: 'Run directly by region admin',
            transferredCount: count,
          },
        });
        return NextResponse.json({ message: `Transfer complete: ${count} records transferred` });
      }

      // Submit a pending request
      const req = await prisma.transferRequest.create({
        data: {
          fromUserId, toUserId, region, reason,
          decisionComment: '',
          status: 'pending',
          requestedByUserId: user.id,
        },
      });
      return NextResponse.json(req, { status: 201 });
    }

    // ── HQ: global direct transfer ────────────────────────────────────────────────
    if (user.role !== 'HQ') {
      return NextResponse.json({ error: 'You do not have permission to transfer records' }, { status: 403 });
    }
    const region = normalizeRegionName(String(body.region || ''));
    const count = await transferRelationships(prisma, fromUserId, toUserId, region || undefined);
    await prisma.transferRequest.create({
      data: {
        fromUserId, toUserId,
        region: region || 'ALL',
        reason,
        status: 'approved',
        requestedByUserId: user.id,
        approvedByUserId: user.id,
        approvedAt: nowLocal(),
        decisionComment: 'HQ ran directly',
        transferredCount: count,
      },
    });
    return NextResponse.json({ message: `Transfer complete: ${count} records transferred` });
  } catch (error) {
    console.error('Transfer request failed:', error);
    return NextResponse.json({ error: publicErrorMessage('Operation failed', error) }, { status: 500 });
  }
}

// GET /api/transfer-request - list transfer requests created by the current user (for LOCAL self-service)
export async function GET() {
  if (!USE_DB) return NextResponse.json([]);
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const requests = await prisma.transferRequest.findMany({
      where: { requestedByUserId: user.id },
      include: {
        fromUser: { select: { id: true, displayName: true, localOffice: true } },
        toUser:   { select: { id: true, displayName: true, localOffice: true } },
        approvedBy: { select: { id: true, displayName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(requests);
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage('Query failed', error) }, { status: 500 });
  }
}
