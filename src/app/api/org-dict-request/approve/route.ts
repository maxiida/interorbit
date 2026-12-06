import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { notifyUser } from '@/lib/notify';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { nowLocal } from '@/lib/appTime';

// POST /api/org-dict-request/approve - HQ approves a level-2 org change request
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') {
      return NextResponse.json({ error: 'Only HQ admins can approve level-2 org changes' }, { status: 403 });
    }

    const body = await request.json();
    const { requestId, action, decisionComment = '' } = body;

    if (!requestId || !['approve', 'reject'].includes(action)) {
      return NextResponse.json(
        { error: 'Invalid parameters: requestId and action (approve/reject) are required' },
        { status: 400 },
      );
    }

    const req = await prisma.orgDictRequest.findUnique({ where: { id: requestId } });
    if (!req) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
    if (req.status !== 'pending') {
      return NextResponse.json({ error: 'This request has already been processed' }, { status: 400 });
    }

    const now = nowLocal();

    if (action === 'approve') {
      if (req.type === 'create') {
        const existing = await prisma.orgDict.findFirst({
          where: { region: req.region, orgName: req.orgName },
        });
        if (existing) {
          if (existing.isActive) {
            return NextResponse.json({ error: 'This org already exists (it may have been created another way)' }, { status: 409 });
          }
          // Reactivate a deactivated org with the same name
          await prisma.orgDict.update({
            where: { id: existing.id },
            data: { isActive: true },
          });
        } else {
          const maxSort = await prisma.orgDict.findFirst({
            where: { region: req.region },
            orderBy: { sortOrder: 'desc' },
            select: { sortOrder: true },
          });
          await prisma.orgDict.create({
            data: {
              region: req.region,
              orgName: req.orgName,
              sortOrder: (maxSort?.sortOrder || 0) + 1,
              isActive: true,
            },
          });
        }
      } else if (req.type === 'update') {
        if (!req.orgDictId) {
          return NextResponse.json({ error: 'Malformed request data: missing orgDictId' }, { status: 500 });
        }
        let changes: Record<string, unknown> = {};
        try { changes = JSON.parse(req.changes); } catch {}
        const data: Record<string, unknown> = {};
        if (typeof changes.orgName === 'string') data.orgName = changes.orgName;
        if (typeof changes.sortOrder === 'number') data.sortOrder = changes.sortOrder;
        if (Object.keys(data).length > 0) {
          await prisma.orgDict.update({ where: { id: req.orgDictId }, data });
        }
      } else if (req.type === 'delete') {
        if (!req.orgDictId) {
          return NextResponse.json({ error: 'Malformed request data: missing orgDictId' }, { status: 500 });
        }
        const org = await prisma.orgDict.findUnique({ where: { id: req.orgDictId } });
        if (org && org.isActive) {
          const refCount = await prisma.prmRecord.count({
            where: { ownerOrgId: req.orgDictId, isDeleted: false },
          });
          if (refCount > 0) {
            return NextResponse.json(
              { error: `This org still has ${refCount} relationship records and cannot be deactivated` },
              { status: 409 },
            );
          }
          await prisma.orgDict.update({
            where: { id: req.orgDictId },
            data: { isActive: false },
          });
        }
      }
    }

    const updated = await prisma.orgDictRequest.update({
      where: { id: requestId },
      data: {
        status: action === 'approve' ? 'approved' : 'rejected',
        approvedByUserId: user.id,
        approvedAt: now,
        decisionComment: String(decisionComment),
      },
    });

    // Notify the requester
    const typeLabel = req.type === 'create' ? 'create' : req.type === 'update' ? 'edit' : 'deactivate';
    const targetName = req.type === 'create'
      ? req.orgName
      : (req.orgDictId ? (await prisma.orgDict.findUnique({ where: { id: req.orgDictId } }))?.orgName || '' : '');
    const passed = action === 'approve';
    await notifyUser(
      req.requestedByUserId,
      `[${req.region}]-${typeLabel} level-2 org-[${targetName}]-${passed ? 'Approved' : 'Rejected'}`,
      `Your request to ${typeLabel} level-2 org "${targetName}" was ${passed ? 'approved by HQ' : 'rejected by HQ'}${decisionComment ? `; comment: ${decisionComment}` : ''}.`,
      '/members',
    );

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error('Failed to approve level-2 org change request:', error);
    return NextResponse.json({ error: 'Approval failed: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
  }
}
