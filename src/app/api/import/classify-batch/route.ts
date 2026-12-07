// @deprecated - bulk AI classification on the web has moved to the CLI (scripts/batch-classify-records.ts).
// This API is kept as a fallback; the client no longer calls it.

import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession, buildPermissionFilter } from '@/lib/auth';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { classification } from '@/server/ai';
import { DEFAULT_TARGET_OPTIONS, INSUFFICIENT_INFO_LABEL } from '@/server/ai/classification/service';
import { reevaluateRelationStatus, checkDuplicateRelation } from '@/lib/relationStatus';
import { isRegionRole } from '@/lib/userRole';

// INITIAL_IMPORT_TOOL_START
// After an initial import, fill in AI classification batch by batch; the same small-batch flow also classifies a region's unclassified relationships.
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 20;

interface BatchClassifyFailure {
  recordId: number;
  reason: string;
}

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

function isClassified(record: {
  stakeholderType: string;
  targetCategoryId: number | null;
  adminLevel: string;
  titleLevel: string;
}) {
  return Boolean(record.stakeholderType && record.targetCategoryId && record.adminLevel && record.titleLevel);
}

async function getTargetOptions() {
  try {
    const targets = await prisma.targetCategory.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: { name: true },
    });
    return targets.length ? targets.map((target) => target.name) : [...DEFAULT_TARGET_OPTIONS];
  } catch {
    return [...DEFAULT_TARGET_OPTIONS];
  }
}
// INITIAL_IMPORT_TOOL_END

export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();

  try {
    const user = await getSession();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    // INITIAL_IMPORT_TOOL_START
    // Initial bulk classification is limited to HQ / region accounts so local users cannot accidentally touch a whole batch.
    if (user.isMock) {
      return NextResponse.json({ error: 'Demo accounts do not support bulk AI classification' }, { status: 403 });
    }
    if (user.role === 'LOCAL') {
      return NextResponse.json({ error: 'Local users do not support bulk AI classification' }, { status: 403 });
    }

    const body = await request.json().catch(() => null) as {
      importBatchId?: string;
      scope?: 'importBatch' | 'unclassified';
      limit?: number;
      excludeIds?: number[];
    } | null;
    const scope = body?.scope === 'unclassified' ? 'unclassified' : 'importBatch';
    const importBatchId = String(body?.importBatchId || '').trim();
    if (scope === 'importBatch' && !importBatchId) return badRequest('importBatchId is required');
    if (scope === 'unclassified' && !isRegionRole(user.role)) {
      return NextResponse.json({ error: 'AI classification of the relationship library is available to region admins only' }, { status: 403 });
    }

    const limit = Math.max(1, Math.min(MAX_LIMIT, Number(body?.limit || DEFAULT_LIMIT)));
    const excludeIds = Array.isArray(body?.excludeIds)
      ? body.excludeIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)
      : [];

    const permissionFilter = await buildPermissionFilter(user);
    // Do not filter by relationStatus: fetching only NORMAL would keep records flagged INFO_ANOMALY
    // out of the classification queue forever. Only exclude records with an empty city/organization, which cannot be classified anyway.
    const baseWhere: any = {
      ...permissionFilter,
      isDeleted: false,
      NOT: [{ city: '' }, { orgName: '' }],
    };
    if (scope === 'importBatch') baseWhere.importBatchId = importBatchId;

    const needsClassifyWhere = {
      ...baseWhere,
      ...(excludeIds.length ? { id: { notIn: excludeIds } } : {}),
      OR: [
        { stakeholderType: '' },
        { targetCategoryId: null },
        { adminLevel: '' },
        { titleLevel: '' },
      ],
    };

    const total = await prisma.prmRecord.count({ where: needsClassifyWhere });
    const records = await prisma.prmRecord.findMany({
      where: needsClassifyWhere,
      orderBy: { id: 'asc' },
      take: limit,
    });

    let success = 0;
    let failed = 0;
    let skipped = 0;
    let manualReview = 0;
    const failures: BatchClassifyFailure[] = [];
    const targetOptions = await getTargetOptions();

    for (const record of records) {
      try {
        if (isClassified(record)) {
          skipped++;
          continue;
        }
        if (!record.city || !record.orgName) {
          skipped++;
          failures.push({ recordId: record.id, reason: 'Missing city or organization name, so it cannot be classified' });
          continue;
        }

        const result = await classification.analyzeRecordClassification(
          {
            city: record.city,
            orgName: record.orgName,
            department: record.department,
            contactTitle: record.contactTitle,
            contactName: record.contactName,
            contactInfo: record.contactInfo,
            maintainerOrg: record.maintainerOrg,
            remark: record.remark,
          },
          { role: user.role, userRegion: user.region || '', targetOptions },
        );

        if (result.meta.classificationStatus === 'TECH_FAILED') {
          failed++;
          failures.push({
            recordId: record.id,
            reason: result.meta.techFailedReason || result.meta.classificationWarning || 'AI classification failed for a technical reason',
          });
          continue;
        }

        // "Insufficient info" does not take a target list slot, matching reclassification on the create and detail pages
        const cat = result.data.targetCategoryList && result.data.targetCategoryList !== INSUFFICIENT_INFO_LABEL
          ? await prisma.targetCategory.findFirst({
              where: { name: result.data.targetCategoryList, isActive: true },
              select: { id: true },
            })
          : null;

        const updatedRecord = await prisma.prmRecord.update({
          where: { id: record.id },
          data: {
            stakeholderType: result.data.stakeholderType,
            targetCategoryId: cat?.id ?? null,
            adminLevel: result.data.adminLevel,
            titleLevel: result.data.titleLevel,
          },
        });

        const isDuplicate = await checkDuplicateRelation(prisma, {
          region: updatedRecord.region,
          orgName: updatedRecord.orgName,
          department: updatedRecord.department,
          contactTitle: updatedRecord.contactTitle,
          contactName: updatedRecord.contactName,
        }, record.id);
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
        }, { isDuplicate });
        if (newStatus !== updatedRecord.relationStatus) {
          await prisma.prmRecord.update({ where: { id: record.id }, data: { relationStatus: newStatus } });
        }

        if (result.meta.requiresManualReview) {
          manualReview++;
          failures.push({ recordId: record.id, reason: result.meta.manualReviewReason || 'Needs manual review: not enough info to classify, or the business rule is unclear' });
        }

        success++;
      } catch (error) {
        failed++;
        failures.push({
          recordId: record.id,
          reason: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    const processed = success + failed + skipped;
    const remaining = await prisma.prmRecord.count({ where: needsClassifyWhere });

    return NextResponse.json({
      total,
      processed,
      success,
      failed,
      skipped,
      manualReview,
      remaining,
      hasMore: remaining > 0,
      failures,
    });
    // INITIAL_IMPORT_TOOL_END
  } catch (error) {
    console.error('Bulk AI classification failed:', error);
    return NextResponse.json({ error: publicErrorMessage('Bulk AI classification failed', error) }, { status: 500 });
  }
}
