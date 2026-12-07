import type { PrismaClient } from '@prisma/client';
import { checkDuplicateRelation, normalizeRelationStatus, reevaluateRelationStatus } from '@/lib/relationStatus';
import { analyzeRecordClassification, DEFAULT_TARGET_OPTIONS, INSUFFICIENT_INFO_LABEL } from './service';

// Classify one stored relationship and (optionally) write the result back: the four classification fields
// plus relationStatus, which is recomputed from the merged record. Shared by the background jobs
// (full reclassification and the daily backfill), so every entry point ends the same way.

export const CLASSIFIABLE_RECORD_SELECT = {
  id: true,
  region: true,
  city: true,
  orgName: true,
  department: true,
  contactTitle: true,
  contactName: true,
  contactInfo: true,
  maintainerOrg: true,
  remark: true,
  maintainer: true,
  filler: true,
  priority: true,
  stakeholderType: true,
  targetCategoryId: true,
  adminLevel: true,
  titleLevel: true,
  relationStatus: true,
} as const;

export interface ClassifiableRecord {
  id: number;
  region: string;
  city: string;
  orgName: string;
  department: string;
  contactTitle: string;
  contactName: string;
  contactInfo: string;
  maintainerOrg: string;
  remark: string;
  maintainer: string;
  filler: string;
  priority: string;
  stakeholderType: string;
  targetCategoryId: number | null;
  adminLevel: string;
  titleLevel: string;
  relationStatus: string;
}

export interface ClassificationTargets {
  /** Names offered to the classifier, in dictionary order. */
  options: string[];
  /** Active target list items by name. */
  idByName: Map<string, number>;
}

export interface RecordClassificationOutcome {
  ok: boolean;
  /** Why it failed (ok = false). */
  error?: string;
  /** The rules could not decide, so the AI was asked. */
  usedAI: boolean;
  /** Any of the four classification fields differs from what was stored. */
  changed: boolean;
  /** The stored stakeholder type was set and the new one differs. */
  stakeholderChanged: boolean;
  /** Old and new stakeholder types fall in different groups (e.g. government → media). */
  crossDomain: boolean;
  /** The classifier flagged the result for a person to check. */
  needsReview: boolean;
}

export async function loadClassificationTargets(prisma: PrismaClient): Promise<ClassificationTargets> {
  const rows = await prisma.targetCategory.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: 'asc' },
    select: { id: true, name: true },
  });
  return {
    options: rows.length ? rows.map((row) => row.name) : [...DEFAULT_TARGET_OPTIONS],
    idByName: new Map(rows.map((row) => [row.name, row.id])),
  };
}

/** Records with no city or organization cannot be classified; callers skip them. */
export function isClassifiable(record: Pick<ClassifiableRecord, 'city' | 'orgName'>): boolean {
  return Boolean((record.city || '').trim() && (record.orgName || '').trim());
}

function typeGroup(stakeholderType: string): string {
  const value = (stakeholderType || '').toLowerCase();
  if (/media|kol|creator/.test(value)) return 'media';
  if (/association|expert|society|chamber/.test(value)) return 'association';
  if (/government|agenc|regulator|authorit|department|court|enforcement|public|community/.test(value)) return 'government';
  return 'other';
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function classifyRecord(
  prisma: PrismaClient,
  record: ClassifiableRecord,
  targets: ClassificationTargets,
  options: { write: boolean },
): Promise<RecordClassificationOutcome> {
  const input = {
    city: record.city,
    orgName: record.orgName,
    department: record.department,
    contactTitle: record.contactTitle,
    contactName: record.contactName,
    contactInfo: record.contactInfo,
    maintainerOrg: record.maintainerOrg,
    remark: record.remark,
  };

  // A technical failure (provider timeout, rate limit, bad JSON) gets one more try after a short pause.
  let result = await analyzeRecordClassification(input, { targetOptions: targets.options });
  if (result.meta.classificationStatus === 'TECH_FAILED') {
    await sleep(1500);
    result = await analyzeRecordClassification(input, { targetOptions: targets.options });
  }

  const usedAI = Boolean(result.meta.needAI);
  if (result.meta.classificationStatus === 'TECH_FAILED') {
    return {
      ok: false,
      error: result.meta.techFailedReason || result.meta.classificationWarning || 'AI classification failed for a technical reason',
      usedAI,
      changed: false,
      stakeholderChanged: false,
      crossDomain: false,
      needsReview: true,
    };
  }

  const next = result.data;
  // "Not enough info" does not take a target list slot, matching reclassification on the create and detail pages.
  const targetCategoryId = next.targetCategoryList && next.targetCategoryList !== INSUFFICIENT_INFO_LABEL
    ? targets.idByName.get(next.targetCategoryList) ?? null
    : null;

  const changed = next.stakeholderType !== record.stakeholderType
    || targetCategoryId !== record.targetCategoryId
    || next.adminLevel !== record.adminLevel
    || next.titleLevel !== record.titleLevel;
  const stakeholderChanged = Boolean(record.stakeholderType) && next.stakeholderType !== record.stakeholderType;

  if (options.write) {
    const isDuplicate = await checkDuplicateRelation(prisma, {
      region: record.region,
      orgName: record.orgName,
      department: record.department,
      contactTitle: record.contactTitle,
      contactName: record.contactName,
    }, record.id);
    const relationStatus = await reevaluateRelationStatus(prisma, {
      stakeholderType: next.stakeholderType,
      maintainer: record.maintainer,
      filler: record.filler,
      region: record.region,
      city: record.city,
      orgName: record.orgName,
      department: record.department,
      contactTitle: record.contactTitle,
      contactName: record.contactName,
      contactInfo: record.contactInfo,
      priority: record.priority,
    }, { isDuplicate });

    const statusChanged = relationStatus !== normalizeRelationStatus(record.relationStatus);
    if (changed || statusChanged) {
      await prisma.prmRecord.update({
        where: { id: record.id },
        data: {
          stakeholderType: next.stakeholderType,
          targetCategoryId,
          adminLevel: next.adminLevel,
          titleLevel: next.titleLevel,
          ...(statusChanged ? { relationStatus } : {}),
        },
      });
    }
  }

  return {
    ok: true,
    usedAI,
    changed,
    stakeholderChanged,
    crossDomain: stakeholderChanged && typeGroup(record.stakeholderType) !== typeGroup(next.stakeholderType),
    needsReview: Boolean(result.meta.requiresManualReview),
  };
}

/** Run `worker` over `items` with at most `concurrency` in flight; results keep the input order. */
export async function mapWithConcurrency<T, R>(items: T[], concurrency: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const lanes = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(lanes);
  return results;
}
