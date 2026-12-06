import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession, buildPermissionFilter } from '@/lib/auth';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { reevaluateRelationStatus, checkDuplicateRelation } from '@/lib/relationStatus';
import { STAKEHOLDER_TYPE_OPTIONS, ADMIN_LEVEL_OPTIONS, TITLE_LEVEL_OPTIONS } from '@/lib/constants';

// The write end of bulk classification ("dry run → review → write").
// Writes only the values finalized in the client review and calls no AI. Everything from the client is validated as external input.
const MAX_ITEMS = 1000;

interface ApplyItem {
  recordId: number;
  stakeholderType: string;
  targetCategoryId: number | null;
  adminLevel: string;
  titleLevel: string;
  /** The record's updatedAt at dry-run time, used to detect edits by others during review */
  updatedAt: string;
}

type SkipCode = 'NOT_FOUND' | 'CONFLICT' | 'INVALID' | 'FAILED';

interface SkipEntry {
  recordId: number;
  code: SkipCode;
  reason: string;
}

export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();

  const user = await getSession();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (user.isMock) {
    return NextResponse.json({ error: 'Demo accounts do not support bulk AI classification' }, { status: 403 });
  }
  if (user.role === 'LOCAL') {
    return NextResponse.json({ error: 'Local users do not support bulk AI classification' }, { status: 403 });
  }

  const body = await request.json().catch(() => null) as { items?: ApplyItem[] } | null;
  const items = Array.isArray(body?.items) ? body!.items : [];
  if (items.length === 0) {
    return NextResponse.json({ error: 'No records to write' }, { status: 400 });
  }
  if (items.length > MAX_ITEMS) {
    return NextResponse.json({ error: `At most ${MAX_ITEMS} records per write` }, { status: 400 });
  }

  const ids = items
    .map((item) => Number(item?.recordId))
    .filter((id) => Number.isInteger(id) && id > 0);

  // Permissions: only records inside the current account's visible scope count; ids from the client are never trusted.
  const permissionFilter = await buildPermissionFilter(user);
  const permitted = await prisma.prmRecord.findMany({
    where: { ...permissionFilter, isDeleted: false, id: { in: ids } },
  });
  const permittedById = new Map(permitted.map((record) => [record.id, record]));

  // The target list only accepts items still active in the dictionary.
  const activeTargets = await prisma.targetCategory.findMany({
    where: { isActive: true },
    select: { id: true },
  });
  const activeTargetIds = new Set(activeTargets.map((target) => target.id));

  const applied: number[] = [];
  const skipped: SkipEntry[] = [];
  let infoAnomaly = 0;
  let employeeAnomaly = 0;

  for (const item of items) {
    const recordId = Number(item?.recordId);
    const record = permittedById.get(recordId);
    if (!record) {
      skipped.push({ recordId, code: 'NOT_FOUND', reason: 'Record not found or outside your permissions' });
      continue;
    }

    // If someone else edited it during review, do not overwrite with the stale draft.
    if (record.updatedAt.toISOString() !== String(item.updatedAt)) {
      skipped.push({ recordId, code: 'CONFLICT', reason: 'This record was edited by someone else during review' });
      continue;
    }

    const stakeholderType = String(item.stakeholderType || '');
    const adminLevel = String(item.adminLevel || '');
    const titleLevel = String(item.titleLevel || '');
    const targetCategoryId = item.targetCategoryId == null ? null : Number(item.targetCategoryId);

    if (!STAKEHOLDER_TYPE_OPTIONS.includes(stakeholderType)) {
      skipped.push({ recordId, code: 'INVALID', reason: `Invalid relationship category: ${stakeholderType || '(empty)'}` });
      continue;
    }
    if (!ADMIN_LEVEL_OPTIONS.includes(adminLevel)) {
      skipped.push({ recordId, code: 'INVALID', reason: `Invalid government level: ${adminLevel || '(empty)'}` });
      continue;
    }
    if (!TITLE_LEVEL_OPTIONS.includes(titleLevel)) {
      skipped.push({ recordId, code: 'INVALID', reason: `Invalid seniority: ${titleLevel || '(empty)'}` });
      continue;
    }
    if (targetCategoryId !== null && !activeTargetIds.has(targetCategoryId)) {
      skipped.push({ recordId, code: 'INVALID', reason: 'Target list item not found or deactivated' });
      continue;
    }

    try {
      const updated = await prisma.prmRecord.update({
        where: { id: recordId },
        data: { stakeholderType, targetCategoryId, adminLevel, titleLevel },
      });

      // relationStatus depends only on the record's own fields + duplicate detection, not on AI results,
      // so after a manual reclassification it is enough to recompute it here; the draft carries no AI intermediate state.
      const isDuplicate = await checkDuplicateRelation(
        prisma,
        {
          region: updated.region,
          orgName: updated.orgName,
          department: updated.department,
          contactTitle: updated.contactTitle,
          contactName: updated.contactName,
        },
        recordId,
      );
      const newStatus = await reevaluateRelationStatus(
        prisma,
        {
          stakeholderType: updated.stakeholderType,
          maintainer: updated.maintainer,
          filler: updated.filler,
          region: updated.region,
          city: updated.city,
          orgName: updated.orgName,
          department: updated.department,
          contactTitle: updated.contactTitle,
          contactName: updated.contactName,
          contactInfo: updated.contactInfo,
          priority: updated.priority,
        },
        { isDuplicate },
      );
      if (newStatus !== updated.relationStatus) {
        await prisma.prmRecord.update({ where: { id: recordId }, data: { relationStatus: newStatus } });
      }
      if (newStatus === 'INFO_ANOMALY') infoAnomaly++;
      if (newStatus === 'EMPLOYEE_ANOMALY') employeeAnomaly++;

      applied.push(recordId);
    } catch (error) {
      skipped.push({
        recordId,
        code: 'FAILED',
        reason: error instanceof Error ? error.message : 'Write failed',
      });
    }
  }

  return NextResponse.json({
    requested: items.length,
    appliedCount: applied.length,
    applied,
    skippedCount: skipped.length,
    skipped,
    infoAnomaly,
    employeeAnomaly,
  });
}
