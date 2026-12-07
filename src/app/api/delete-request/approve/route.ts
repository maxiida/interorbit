import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { notifyUser } from '@/lib/notify';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { MOCK_ROLE_COOKIE, parseMockRole } from '@/lib/mockRole';
import { approveMockRequest } from '@/lib/mock/runtimeStore';
import { nowLocal } from '@/lib/appTime';
import { isRegionRole } from '@/lib/userRole';
import { normalizeRegionName } from '@/lib/constants';
import { reevaluateFormerDuplicateGroup } from '@/lib/relationStatus';

// POST /api/delete-request/approve - region approves a delete request
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
    if (mockRole !== 'REGION') return NextResponse.json({ error: 'Switch to the region view to approve' }, { status: 403 });
    const body = await request.json();
    const updated = approveMockRequest('delete', Number(body.requestId), body.action, String(body.decisionComment || ''));
    if (!updated) return NextResponse.json({ error: 'Request not found or already processed' }, { status: 404 });
    return NextResponse.json({ success: true, data: updated });
  }
  if (!USE_DB) return dbUnavailable();
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    // Only REGION can approve; HQ can only view
    if (!isRegionRole(user.role)) {
      return NextResponse.json(
        { error: 'Not allowed: only region admins can approve. HQ can review this on the audit log page' },
        { status: 403 },
      );
    }

    const body = await request.json();
    const { requestId, action, decisionComment = '' } = body;

    if (!requestId || !['approve', 'reject'].includes(action)) {
      return NextResponse.json(
        { error: 'Invalid parameters: requestId and action (approve/reject) are required' },
        { status: 400 },
      );
    }

    const deleteRequest = await prisma.deleteRequest.findUnique({
      where: { id: requestId },
    });
    if (!deleteRequest) return NextResponse.json({ error: 'Request not found' }, { status: 404 });

    // Only requests from your own region can be approved
    if (normalizeRegionName(deleteRequest.region) !== normalizeRegionName(user.effectiveRegion)) {
      return NextResponse.json({ error: 'You cannot approve requests from other regions' }, { status: 403 });
    }
    if (deleteRequest.status !== 'pending') {
      return NextResponse.json({ error: 'This request has already been processed' }, { status: 400 });
    }

    if (action === 'approve') {
      const doomed = await prisma.prmRecord.findUnique({
        where: { id: deleteRequest.recordId },
        select: { region: true, orgName: true, department: true, contactTitle: true, contactName: true },
      });

      await prisma.prmRecord.update({
        where: { id: deleteRequest.recordId },
        data: {
          isDeleted: true,
          deletedAt: nowLocal(),
          deletedByUserId: user.id,  // String UID
        },
      });

      // After deleting one record from a duplicate group, the remaining one may no longer be a duplicate, so its "Incomplete Info" status must be cleared.
      // Recompute explicitly here; nothing else corrects it later.
      if (doomed) {
        await reevaluateFormerDuplicateGroup(prisma, doomed, deleteRequest.recordId)
          .catch((error) => { console.error('Failed to recompute the duplicate group after delete approval:', error); });
      }
    }

    const now = nowLocal();
    const updated = await prisma.deleteRequest.update({
      where: { id: requestId },
      data: {
        status: action === 'approve' ? 'approved' : 'rejected',
        approvedByUserId: user.id,  // String UID
        approvedAt: now,
        decisionComment,
      },
    });

    // Notify the requester of the result
    const record = await prisma.prmRecord.findUnique({
      where: { id: deleteRequest.recordId },
      select: { orgName: true, contactName: true, contactTitle: true },
    });
    const requester = await prisma.user.findUnique({
      where: { id: deleteRequest.requestedByUserId },  // String UID
      select: { displayName: true },
    });
    const passed = action === 'approve';
    const notifyTitle = `[${deleteRequest.region}]-[${requester?.displayName || ''}]-Delete-[${record?.orgName || ''}]-[${record?.contactName || ''}]-${passed ? 'Approved' : 'Rejected'}`;
    await notifyUser(
      deleteRequest.requestedByUserId,
      notifyTitle,
      `Your delete request for "${record?.orgName}" "${record?.contactTitle || ''}" "${record?.contactName}" was ${passed ? 'approved, and the record was soft-deleted' : 'rejected by the region, and the record was kept'}${decisionComment ? `; comment: ${decisionComment}` : ''}.`,
      `/approvals`,
    );

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error('Failed to approve delete request:', error);
    return NextResponse.json({ error: publicErrorMessage('Approval failed', error) }, { status: 500 });
  }
}
