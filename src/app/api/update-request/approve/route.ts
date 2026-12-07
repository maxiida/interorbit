import { relationshipColumnsFromInput } from '@/lib/relationshipPersist';
import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { notifyUser } from '@/lib/notify';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { MOCK_ROLE_COOKIE, parseMockRole } from '@/lib/mockRole';
import { approveMockRequest } from '@/lib/mock/runtimeStore';
import { parsePeopleField } from '@/lib/peopleFields';
import { validatePeopleScope, deriveRecordOrganizations } from '@/lib/orgDerivation';
import { nowLocal } from '@/lib/appTime';
import { extractNewValues } from '@/lib/auditChanges';
import { reevaluateRelationStatus, checkDuplicateRelation, propagateDuplicateGroupStatus, reevaluateFormerDuplicateGroup, buildDedupKey } from '@/lib/relationStatus';
import { ensureInactiveUsersFromRaw } from '@/lib/ensureInactiveUsers';
import { isRegionRole } from '@/lib/userRole';
import { normalizeRegionName } from '@/lib/constants';

// All fields that approval may write back to the main table (system fields are never on this list)
const ALLOWED_FIELDS = [
  'stakeholderType', 'adminLevel', 'targetCategoryId', 'city',
  'orgName', 'department', 'contactTitle', 'titleLevel', 'contactName', 'contactInfo',
  'priority', 'maintainer', 'filler', 'remark',
] as const;

// POST /api/update-request/approve - region approves an edit request
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
    if (mockRole !== 'REGION') return NextResponse.json({ error: 'Switch to the region view to approve' }, { status: 403 });
    const body = await request.json();
    const updated = approveMockRequest('update', Number(body.requestId), body.action, String(body.decisionComment || ''));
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

    const updateRequest = await prisma.updateRequest.findUnique({
      where: { id: requestId },
    });
    if (!updateRequest) return NextResponse.json({ error: 'Request not found' }, { status: 404 });

    // Only requests from your own region can be approved
    if (normalizeRegionName(updateRequest.region) !== normalizeRegionName(user.effectiveRegion)) {
      return NextResponse.json({ error: 'You cannot approve requests from other regions' }, { status: 403 });
    }
    if (updateRequest.status !== 'pending') {
      return NextResponse.json({ error: 'This request has already been processed' }, { status: 400 });
    }

    if (action === 'approve') {
      // Parse changes and write only whitelisted fields so system fields cannot be overwritten
      let rawChanges: Record<string, any> = {};
      try {
        rawChanges = JSON.parse(updateRequest.changes);
      } catch (error) {
        return NextResponse.json({ error: publicErrorMessage('changes data is malformed', error) }, { status: 500 });
      }

      const flatValues = extractNewValues(rawChanges);
      const safeChanges: Record<string, any> = {};
      for (const key of ALLOWED_FIELDS) {
        if (flatValues[key] !== undefined) safeChanges[key] = flatValues[key];
      }

      // Numeric fields need converting from strings back to the right type
      if (safeChanges.targetCategoryId !== undefined) {
        safeChanges.targetCategoryId =
          safeChanges.targetCategoryId === '' || safeChanges.targetCategoryId === null
            ? null
            : Number(safeChanges.targetCategoryId);
      }

      // When the owner or filler changes, run the shared validation + derivation
      if (safeChanges.maintainer || safeChanges.filler) {
        const existingRecord = await prisma.prmRecord.findUnique({
          where: { id: updateRequest.recordId },
          select: { maintainer: true, filler: true, region: true },
        });

        const maintainerParsed = safeChanges.maintainer
          ? await parsePeopleField(prisma, safeChanges.maintainer)
          : null;
        const fillerParsed = safeChanges.filler
          ? await parsePeopleField(prisma, safeChanges.filler)
          : null;

        // Merge existing + changes → final full list of people
        const finalMaintainerRaw = safeChanges.maintainer ?? existingRecord?.maintainer;
        const finalFillerRaw = safeChanges.filler ?? existingRecord?.filler;

        if (maintainerParsed) safeChanges.maintainer = maintainerParsed.uids;
        if (fillerParsed) safeChanges.filler = fillerParsed.uids;

        const mUids = (maintainerParsed?.uids || existingRecord?.maintainer || '').split(',').filter(Boolean);
        const fUids = (fillerParsed?.uids || existingRecord?.filler || '').split(',').filter(Boolean);

        try {
          await ensureInactiveUsersFromRaw(prisma, finalMaintainerRaw, finalFillerRaw);
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Couldn’t backfill owner/filler users';
          return NextResponse.json({ error: message }, { status: 400 });
        }

        const peopleValidation = await validatePeopleScope(prisma, user, mUids, fUids, {
          maintainerRaw: finalMaintainerRaw,
          fillerRaw: finalFillerRaw,
          recordRegion: existingRecord?.region || updateRequest.region || '',
        });
        if (!peopleValidation.valid) {
          return NextResponse.json({ error: peopleValidation.errors.join('; ') }, { status: 400 });
        }

        if (safeChanges.maintainer || safeChanges.filler) {
          const orgDerivation = await deriveRecordOrganizations(prisma, mUids, undefined, {
            maintainerRaw: finalMaintainerRaw,
            fillerRaw: finalFillerRaw,
            fillerUids: fUids,
            recordRegion: existingRecord?.region || updateRequest.region || '',
          });
          safeChanges.maintainerOrg = orgDerivation.maintainerOrg;
          safeChanges.maintainerOrgId = null;
          safeChanges.maintainerDerivedRegionCode = orgDerivation.maintainerDerivedRegionCode;
          safeChanges.maintainerDerivedRegionName = orgDerivation.maintainerDerivedRegionName;
          safeChanges.maintainerMilitaryBranchCode = orgDerivation.maintainerMilitaryBranchCode;
          safeChanges.maintainerMilitaryBranchName = orgDerivation.maintainerMilitaryBranchName;
          safeChanges.maintainerSecondaryOrgCode = orgDerivation.maintainerSecondaryOrgCode;
          safeChanges.maintainerSecondaryOrgName = orgDerivation.maintainerSecondaryOrgName;
        }
      }

      // Read the dedup key fields before approval
      const beforeRecord = await prisma.prmRecord.findUnique({
        where: { id: updateRequest.recordId },
        select: { region: true, orgName: true, department: true, contactTitle: true, contactName: true },
      });

      // Relationship model fields; "my strength" belongs to the person who asked for the change
      const current = await prisma.prmRecord.findUnique({ where: { id: updateRequest.recordId } });
      const requester = await prisma.user.findUnique({ where: { id: updateRequest.requestedByUserId }, select: { displayName: true, username: true } });
      const relationshipData = current
        ? relationshipColumnsFromInput(
          flatValues,
          { ...current, maintainerNames: (await parsePeopleField(prisma, current.maintainer)).names },
          requester?.displayName || requester?.username || '',
        )
        : {};

      await prisma.prmRecord.update({
        where: { id: updateRequest.recordId },
        data: { ...safeChanges, ...relationshipData, lastConfirmedAt: nowLocal() },
      });

      // Re-evaluate relationStatus (based on the merged record)
      const updatedRecord = await prisma.prmRecord.findUnique({
        where: { id: updateRequest.recordId },
        select: { stakeholderType: true, maintainer: true, filler: true, region: true, city: true, orgName: true, department: true, contactTitle: true, contactName: true, contactInfo: true, priority: true },
      });
      if (updatedRecord) {
        const newDedupFields = {
          region: updatedRecord.region, orgName: updatedRecord.orgName,
          department: updatedRecord.department, contactTitle: updatedRecord.contactTitle,
          contactName: updatedRecord.contactName,
        };
        const isDuplicate = await checkDuplicateRelation(prisma, newDedupFields, updateRequest.recordId);
        const newStatus = await reevaluateRelationStatus(prisma, {
          stakeholderType: updatedRecord.stakeholderType,
          maintainer: updatedRecord.maintainer,
          filler: updatedRecord.filler,
          region: updatedRecord.region,
          city: updatedRecord.city,
          orgName: updatedRecord.orgName,
          department: updatedRecord.department,
          contactTitle: updatedRecord.contactTitle,
          contactName: updatedRecord.contactName,
          contactInfo: updatedRecord.contactInfo,
          priority: updatedRecord.priority,
        }, { isDuplicate });
        await prisma.prmRecord.update({
          where: { id: updateRequest.recordId },
          data: { relationStatus: newStatus },
        });
        // dedup key changed: re-evaluate the old group (may no longer be duplicate) + the new group (may become duplicate)
        if (beforeRecord && buildDedupKey(beforeRecord) !== buildDedupKey(newDedupFields)) {
          await reevaluateFormerDuplicateGroup(prisma, beforeRecord, updateRequest.recordId);
        }
        if (isDuplicate) {
          await propagateDuplicateGroupStatus(prisma, newDedupFields);
        }
      }
    }

    const now = nowLocal();
    const updated = await prisma.updateRequest.update({
      where: { id: requestId },
      data: {
        status: action === 'approve' ? 'approved' : 'rejected',
        approvedByUserId: user.id,
        approvedAt: now,
        decisionComment,
      },
    });

    // Notify the requester of the result
    const record = await prisma.prmRecord.findUnique({
      where: { id: updateRequest.recordId },
      select: { orgName: true, contactName: true, contactTitle: true },
    });
    const requester = await prisma.user.findUnique({
      where: { id: updateRequest.requestedByUserId },
      select: { displayName: true },
    });
    const passed = action === 'approve';
    const notifyTitle = `[${updateRequest.region}]-[${requester?.displayName || ''}]-Edit-[${record?.orgName || ''}]-[${record?.contactName || ''}]-${passed ? 'Approved' : 'Rejected'}`;
    await notifyUser(
      updateRequest.requestedByUserId,
      notifyTitle,
      `Your edit request for "${record?.orgName}" "${record?.contactTitle || ''}" "${record?.contactName}" was ${passed ? 'approved' : 'rejected by the region'}${decisionComment ? `; comment: ${decisionComment}` : ''}.`,
      `/records/${updateRequest.recordId}`,
    );

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error('Failed to approve edit request:', error);
    return NextResponse.json({ error: publicErrorMessage('Approval failed', error) }, { status: 500 });
  }
}
