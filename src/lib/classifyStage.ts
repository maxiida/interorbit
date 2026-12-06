import { INSUFFICIENT_INFO_LABEL } from '@/server/ai/classification/service';

/**
 * Three classification stages: the single definition in the system; display, filters, and stats all read from here.
 *
 * Without adding a column, the existing columns distinguish three states:
 *   UNCLASSIFIED      one of the four classification fields is empty → never classified, or the AI gateway was down at the time
 *   INSUFFICIENT_INFO relationship category = "Insufficient Info" → classified, but the org/department/title info was not enough to decide
 *   CLASSIFIED        all four fields are filled and the category is not"Insufficient Info"
 *
 * "Technical failure" and "never run" look identical in the database and cannot be told apart (that would need a new column), but both
 * are handled the same way (wait for the reclassification job to rerun), so they share the UNCLASSIFIED stage without any practical impact.
 */
export type ClassifyStage = 'CLASSIFIED' | 'INSUFFICIENT_INFO' | 'UNCLASSIFIED';

export const CLASSIFY_STAGE_LABELS: Record<ClassifyStage, string> = {
  CLASSIFIED: 'Classified',
  INSUFFICIENT_INFO: 'Not Enough Info',
  UNCLASSIFIED: 'Unclassified',
};

export interface ClassifyStageInput {
  stakeholderType?: string | null;
  adminLevel?: string | null;
  titleLevel?: string | null;
  targetCategoryId?: number | null;
}

export function getClassifyStage(record: ClassifyStageInput): ClassifyStage {
  const stakeholderType = String(record.stakeholderType ?? '').trim();
  // Check "Insufficient Info" first: these records also have an empty target list and would otherwise be counted as unclassified
  if (stakeholderType === INSUFFICIENT_INFO_LABEL) return 'INSUFFICIENT_INFO';
  const missing =
    !stakeholderType
    || record.targetCategoryId == null
    || !String(record.adminLevel ?? '').trim()
    || !String(record.titleLevel ?? '').trim();
  return missing ? 'UNCLASSIFIED' : 'CLASSIFIED';
}

/** Any of the four classification fields is empty; reused in Prisma where clauses */
export const MISSING_CLASSIFY_FIELD_CONDITIONS = [
  { stakeholderType: '' },
  { targetCategoryId: null },
  { adminLevel: '' },
  { titleLevel: '' },
] as const;

/** where: insufficient info */
export function insufficientInfoWhere() {
  return { stakeholderType: INSUFFICIENT_INFO_LABEL };
}

/** where: unclassified (excluding insufficient info, otherwise the two stages overlap) */
export function unclassifiedWhere() {
  return {
    NOT: [{ stakeholderType: INSUFFICIENT_INFO_LABEL }],
    OR: [...MISSING_CLASSIFY_FIELD_CONDITIONS],
  };
}
