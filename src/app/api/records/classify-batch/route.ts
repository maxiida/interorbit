import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession, buildPermissionFilter } from '@/lib/auth';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { classification } from '@/server/ai';
import { DEFAULT_TARGET_OPTIONS, INSUFFICIENT_INFO_LABEL } from '@/server/ai/classification/service';
import { reevaluateRelationStatus, checkDuplicateRelation } from '@/lib/relationStatus';

const BATCH_SIZE = 20;
// Maximum proposals returned by one dry run. Today each region has only a dozen or so unclassified records and a few hundred overall,
// so this cap is just a safeguard; if it is ever hit, the done event carries truncated=true to tell the client.
const DRY_RUN_MAX = 1000;

type ClassifyResult = Awaited<ReturnType<typeof classification.analyzeRecordClassification>>;

// Review flag: decides whether this row is highlighted in the review table and whether it is checked by default.
// Everything is checked by default (the volume is small and each row gets reviewed); only rows with no writable value at all start unchecked.
function buildReviewFlags(result: ClassifyResult, cat: { id: number; name: string } | null) {
  const flags: string[] = [];
  const notes: string[] = [];
  const sources = (result.meta as { sources?: Record<string, string> }).sources || {};

  if (result.meta.classificationStatus === 'TECH_FAILED') {
    flags.push('TECH_FAILED');
    notes.push(result.meta.techFailedReason || result.meta.classificationWarning || 'AI classification failed');
  }
  if (result.data.stakeholderType === INSUFFICIENT_INFO_LABEL) {
    flags.push('INSUFFICIENT');
    notes.push('AI could not determine the relationship category; pick one manually or skip');
  }
  if (result.meta.classificationStatus === 'AI_INFO_ANOMALY') {
    flags.push('AI_ANOMALY');
    notes.push(result.meta.classificationWarning || 'AI judged this relationship itself to be invalid');
  }
  if (sources.targetCategoryList === 'fallback') {
    flags.push('TARGET_FALLBACK');
    notes.push('The target list is a fallback mapping; please check it');
  }
  if (sources.adminLevel === 'fallback' || sources.titleLevel === 'fallback') {
    flags.push('LEVEL_FALLBACK');
    notes.push('Admin level or seniority used a default value; please check it');
  }
  if (!cat && result.data.targetCategoryList && result.data.targetCategoryList !== INSUFFICIENT_INFO_LABEL) {
    flags.push('TARGET_MISSING');
    notes.push(`Target list "${result.data.targetCategoryList}" is not in the dictionary, so this field will not be written`);
  }

  // These two cases produced no writable category; writing them would only store an empty value, so they start unchecked.
  const defaultChecked = !flags.includes('TECH_FAILED') && !flags.includes('INSUFFICIENT');

  return { flags, notes, defaultChecked };
}

async function getTargetOptions() {
  try {
    const targets = await prisma.targetCategory.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: { name: true },
    });
    return targets.length ? targets.map((t) => t.name) : [...DEFAULT_TARGET_OPTIONS];
  } catch {
    return [...DEFAULT_TARGET_OPTIONS];
  }
}

// Do not filter by relationStatus: fetching only NORMAL would mean records that AI flagged as business anomalies (written as
// INFO_ANOMALY) never re-enter the classification queue and are never retried.
// Only records whose city or organization is empty, which cannot be classified anyway, are excluded, so runs do not report certain failures.
function buildUnclassifiedWhere(permissionFilter: object) {
  return {
    ...permissionFilter,
    isDeleted: false,
    NOT: [{ city: '' }, { orgName: '' }],
    OR: [
      { stakeholderType: '' },
      { targetCategoryId: null },
      { adminLevel: '' },
      { titleLevel: '' },
    ],
  };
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

  const body = await request.json().catch(() => null) as {
    countOnly?: boolean;
    excludeIds?: number[];
    region?: string;
    mode?: 'dryRun';
  } | null;

  // Dry-run mode: compute without writing, stream proposals to the client one by one; after review the client calls /api/records/classify-apply to save them.
  const dryRun = body?.mode === 'dryRun';

  const permissionFilter = await buildPermissionFilter(user);

  const regionFilter: Record<string, unknown> = {};
  if (body?.region && user.role === 'HQ') {
    regionFilter.region = body.region;
  }

  const unclassifiedWhere = buildUnclassifiedWhere({ ...permissionFilter, ...regionFilter });

  if (body?.countOnly) {
    const count = await prisma.prmRecord.count({ where: unclassifiedWhere });
    return NextResponse.json({ unclassifiedCount: count });
  }

  const total = await prisma.prmRecord.count({ where: unclassifiedWhere });
  const targetOptions = await getTargetOptions();

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: Record<string, unknown>) => {
        // enqueue throws after the client disconnects; swallow it to avoid an unhandled Promise rejection.
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
        } catch {
          /* connection closed */
        }
      };

      let processed = 0;
      let success = 0;
      let failed = 0;
      let flagged = 0;
      const failures: { recordId: number; reason: string }[] = [];
      // IDs of records already processed: successful records leave the unclassified set on their own, but failed/unchanged ones still match the filter,
      // so they must be excluded cumulatively to avoid an endless loop of reprocessing.
      const processedIds: number[] = [];

      if (dryRun) {
        try {
          const records = await prisma.prmRecord.findMany({
            where: unclassifiedWhere,
            orderBy: { id: 'asc' },
            take: DRY_RUN_MAX,
            include: { targetCategory: { select: { id: true, name: true } } },
          });
          // When truncated by DRY_RUN_MAX, the progress bar follows the number actually being run this time; otherwise it would never reach 100%
          send({ type: 'start', total: records.length });

          for (const record of records) {
            if (request.signal.aborted) break;
            try {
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

              const cat = result.data.targetCategoryList && result.data.targetCategoryList !== INSUFFICIENT_INFO_LABEL
                ? await prisma.targetCategory.findFirst({
                    where: { name: result.data.targetCategoryList, isActive: true },
                    select: { id: true, name: true },
                  })
                : null;

              const review = buildReviewFlags(result, cat);
              if (review.flags.length) flagged++;
              else success++;

              send({
                type: 'proposal',
                item: {
                  recordId: record.id,
                  updatedAt: record.updatedAt.toISOString(),
                  region: record.region,
                  city: record.city,
                  orgName: record.orgName,
                  department: record.department,
                  contactName: record.contactName,
                  contactTitle: record.contactTitle,
                  before: {
                    stakeholderType: record.stakeholderType,
                    targetCategoryId: record.targetCategoryId,
                    targetName: record.targetCategory?.name || '',
                    adminLevel: record.adminLevel,
                    titleLevel: record.titleLevel,
                  },
                  proposed: {
                    stakeholderType: result.data.stakeholderType,
                    targetCategoryId: cat?.id ?? null,
                    targetName: cat?.name || result.data.targetCategoryList || '',
                    adminLevel: result.data.adminLevel,
                    titleLevel: result.data.titleLevel,
                  },
                  flags: review.flags,
                  notes: review.notes,
                  defaultChecked: review.defaultChecked,
                },
              });
            } catch (error) {
              failed++;
              const reason = error instanceof Error ? error.message : 'Unknown error';
              failures.push({ recordId: record.id, reason });
              send({
                type: 'proposal',
                item: {
                  recordId: record.id,
                  updatedAt: record.updatedAt.toISOString(),
                  region: record.region,
                  city: record.city,
                  orgName: record.orgName,
                  department: record.department,
                  contactName: record.contactName,
                  contactTitle: record.contactTitle,
                  before: {
                    stakeholderType: record.stakeholderType,
                    targetCategoryId: record.targetCategoryId,
                    targetName: record.targetCategory?.name || '',
                    adminLevel: record.adminLevel,
                    titleLevel: record.titleLevel,
                  },
                  proposed: null,
                  flags: ['TECH_FAILED'],
                  notes: [reason],
                  defaultChecked: false,
                },
              });
            }

            processed++;
            send({ type: 'progress', processed, success, failed, flagged });
          }

          send({
            type: 'done',
            processed,
            success,
            failed,
            flagged,
            failures,
            truncated: total > records.length,
            aborted: request.signal.aborted,
          });
        } catch (error) {
          send({ type: 'error', message: error instanceof Error ? error.message : 'Dry run failed' });
        } finally {
          controller.close();
        }
        return;
      }

      send({ type: 'start', total });

      try {
        while (!request.signal.aborted) {
          const records = await prisma.prmRecord.findMany({
            where: {
              ...unclassifiedWhere,
              ...(processedIds.length ? { id: { notIn: processedIds } } : {}),
            },
            orderBy: { id: 'asc' },
            take: BATCH_SIZE,
          });
          if (records.length === 0) break;

          for (const record of records) {
            if (request.signal.aborted) break;
            processedIds.push(record.id);

            try {
              if (!record.city || !record.orgName) {
                failed++;
                failures.push({ recordId: record.id, reason: 'Missing city or organization name' });
                processed++;
                send({ type: 'progress', processed, success, failed });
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
                  reason: result.meta.techFailedReason || result.meta.classificationWarning || 'AI classification failed',
                });
                processed++;
                send({ type: 'progress', processed, success, failed });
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

              const isDuplicate = await checkDuplicateRelation(
                prisma,
                {
                  region: updatedRecord.region,
                  orgName: updatedRecord.orgName,
                  department: updatedRecord.department,
                  contactTitle: updatedRecord.contactTitle,
                  contactName: updatedRecord.contactName,
                },
                record.id,
              );

              const newStatus = await reevaluateRelationStatus(
                prisma,
                {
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
                },
                { isDuplicate },
              );

              if (newStatus !== updatedRecord.relationStatus) {
                await prisma.prmRecord.update({ where: { id: record.id }, data: { relationStatus: newStatus } });
              }

              success++;
            } catch (error) {
              failed++;
              failures.push({
                recordId: record.id,
                reason: error instanceof Error ? error.message : 'Unknown error',
              });
            }

            processed++;
            send({ type: 'progress', processed, success, failed });
          }
        }

        send({ type: 'done', processed, success, failed, failures, aborted: request.signal.aborted });
      } catch (error) {
        send({ type: 'error', message: error instanceof Error ? error.message : 'Bulk classification failed' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  });
}
