import type { PrismaClient } from '@prisma/client';
import { isHqRegion, FIELD_LABELS } from '@/lib/constants';
import { getEmployeeStatus } from '@/lib/employeeStatus';

// ── DB Base issue statuses stored in the DB (English) ────────────────────────────────────────────
export type RelationStatus = 'NORMAL' | 'INFO_ANOMALY' | 'EMPLOYEE_ANOMALY';

// Display status is calculated per record by the backend and returned with list/detail responses (see collectRelationIssues / statusFromIssues);
// there is no second getDisplayStatus / getRelationDisplayInfo anymore, since that was the source of conflicting rules.

// ── Status normalization ─────────────────────────────────────────────────────────────
const STATUS_NORMALIZE_MAP: Record<string, RelationStatus> = {
  'NORMAL': 'NORMAL',
  'INFO_ANOMALY': 'INFO_ANOMALY',
  'EMPLOYEE_ANOMALY': 'EMPLOYEE_ANOMALY',
  'Normal': 'NORMAL',
  'Incomplete Info': 'INFO_ANOMALY',
  'Owner Inactive': 'EMPLOYEE_ANOMALY',
};

export function normalizeRelationStatus(raw: string | null | undefined): RelationStatus {
  if (!raw) return 'NORMAL';
  return STATUS_NORMALIZE_MAP[raw.trim()] ?? 'NORMAL';
}

// ── Derive status from issue flags (Incomplete Info > Owner Inactive > Normal) ─────────────────────
export function deriveRelationStatus(
  hasInfoAnomaly: boolean,
  hasEmployeeAnomaly: boolean,
): RelationStatus {
  if (hasInfoAnomaly) return 'INFO_ANOMALY';
  if (hasEmployeeAnomaly) return 'EMPLOYEE_ANOMALY';
  return 'NORMAL';
}

// ── Incomplete Info: field-level checks ───────────────────────────────────────────────────────
export function isBlankOrSlash(value: unknown): boolean {
  const text = String(value ?? '').trim();
  return !text || text === '/';
}

const REQUIRED_FIELDS_FOR_INFO_CHECK = [
  'city', 'orgName', 'contactTitle', 'contactName', 'contactInfo', 'maintainer',
] as const;

// HQ relationships are maintained separately by each region and fields are often incomplete, so they are never flagged Incomplete Info.
// This looks only at the record's own region, not the caller, so create / edit / import / scripts all get the same exemption.
export function isHqRecord(record: { region?: unknown } | null | undefined): boolean {
  return isHqRegion(typeof record?.region === 'string' ? record.region : '');
}

export function checkInfoAnomalyByRequiredFields(
  record: Record<string, unknown>,
): boolean {
  if (isHqRecord(record)) return false;
  return REQUIRED_FIELDS_FOR_INFO_CHECK.some((f) => isBlankOrSlash(record[f]));
}

function normalizeNoiseValue(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/[\s　]+/g, '')
    .replace(/[^0-9A-Za-z\u4e00-\u9fa5]/g, '');
}

/**
 * Junk value detection (organization name = "none" / "test" / "111" / "aaa" and so on).
 *
 * [Deliberately not part of relationStatus] Production data was fully corrected by hand under the "required empty / duplicate / people"
 * rules, and junk values never lit up for users. Wiring them into the status would suddenly raise alerts users have never seen
 * and undo that manual work. Kept as an export for a future one-off "junk value check" that produces a list for manual review.
 */
export function isObviousGarbageValue(value: unknown): boolean {
  const text = normalizeNoiseValue(value);
  if (!text) return false;
  if (/^(test|demo|sample|example|n\/a|na|tbd|none yet|null|none|nil)$/i.test(text)) return true;
  if (/^\d+$/.test(text) && text.length <= 2) return true;
  if (/^(.)\1{2,}$/.test(text)) return true;
  return false;
}

/** @deprecated equivalent to checkInfoAnomalyByRequiredFields; kept only for existing script call sites */
export function checkInfoAnomalyByHardRules(record: Record<string, unknown>): boolean {
  return checkInfoAnomalyByRequiredFields(record);
}

// ── Duplicate detection ──────────────────────────────────────────────────────────────
export function normalizeDedupValue(v: unknown): string {
  return String(v ?? '')
    .trim()
    .replace(/　/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^\/+$/, '');
}

export function buildDedupKey(r: { region: string; orgName: string; department: string; contactTitle: string; contactName: string }): string {
  return [r.region, r.orgName, r.department, r.contactTitle, r.contactName]
    .map(normalizeDedupValue)
    .join('|');
}

export async function checkDuplicateRelation(
  prisma: PrismaClient,
  record: { region: string; orgName: string; department: string; contactTitle: string; contactName: string },
  excludeId?: number,
): Promise<boolean> {
  const where: Record<string, unknown> = {
    region: normalizeDedupValue(record.region),
    orgName: normalizeDedupValue(record.orgName),
    department: normalizeDedupValue(record.department),
    contactTitle: normalizeDedupValue(record.contactTitle),
    contactName: normalizeDedupValue(record.contactName),
    isDeleted: false,
  };
  if (excludeId) where.id = { not: excludeId };
  const count = await prisma.prmRecord.count({ where: where as any });
  return count > 0;
}

export async function propagateDuplicateGroupStatus(
  prisma: PrismaClient,
  record: { region: string; orgName: string; department: string; contactTitle: string; contactName: string },
): Promise<number> {
  if (isHqRegion(record.region)) return 0;
  const where = {
    region: normalizeDedupValue(record.region),
    orgName: normalizeDedupValue(record.orgName),
    department: normalizeDedupValue(record.department),
    contactTitle: normalizeDedupValue(record.contactTitle),
    contactName: normalizeDedupValue(record.contactName),
    isDeleted: false,
    relationStatus: { not: 'INFO_ANOMALY' },
  };
  const result = await prisma.prmRecord.updateMany({ where: where as any, data: { relationStatus: 'INFO_ANOMALY' } });
  return result.count;
}

type DedupFields = { region: string; orgName: string; department: string; contactTitle: string; contactName: string };

export async function reevaluateFormerDuplicateGroup(
  prisma: PrismaClient,
  oldFields: DedupFields,
  excludeId: number,
): Promise<void> {
  const where: Record<string, unknown> = {
    region: normalizeDedupValue(oldFields.region),
    orgName: normalizeDedupValue(oldFields.orgName),
    department: normalizeDedupValue(oldFields.department),
    contactTitle: normalizeDedupValue(oldFields.contactTitle),
    contactName: normalizeDedupValue(oldFields.contactName),
    isDeleted: false,
    id: { not: excludeId },
  };
  const remaining = await prisma.prmRecord.findMany({
    where: where as any,
    select: {
      id: true, stakeholderType: true, maintainer: true, filler: true,
      region: true, city: true, orgName: true, department: true,
      contactTitle: true, contactName: true, contactInfo: true, priority: true,
    },
  });
  if (remaining.length === 0) return;
  const stillDuplicate = remaining.length > 1;
  for (const rec of remaining) {
    const newStatus = await reevaluateRelationStatus(prisma, {
      stakeholderType: rec.stakeholderType,
      maintainer: rec.maintainer,
      filler: rec.filler,
      region: rec.region,
      city: rec.city,
      orgName: rec.orgName,
      department: rec.department,
      contactTitle: rec.contactTitle,
      contactName: rec.contactName,
      contactInfo: rec.contactInfo,
      priority: rec.priority,
    }, { isDuplicate: stillDuplicate });
    await prisma.prmRecord.update({ where: { id: rec.id }, data: { relationStatus: newStatus } });
  }
}

// ── Single source of truth: a relationship's "issue list" ─────────────────────────────────────────
//
// This is the only place in the system that defines "what counts as an issue". List badges, list filters, detail page reasons, write paths
// and nightly jobs all take their conclusions from here, so there are never several rule sets overwriting each other.
//
// Checks (deliberately only these four; see the comment on isObviousGarbageValue):
//   MISSING_FIELD     required field empty or "/"          → Incomplete Info
//   DUPLICATE         region + organization + department + title + name identical → Incomplete Info
//   PERSON_RESIGNED   owner/filler has left                → Owner Inactive
//   PERSON_NOT_FOUND  owner/filler not found in the system → Owner Inactive
//
// HQ relationships (region = HQ) are fully exempt and always NORMAL.

export type RelationIssueCode =
  | 'MISSING_FIELD'
  | 'DUPLICATE'
  | 'PERSON_RESIGNED'
  | 'PERSON_NOT_FOUND';

export interface RelationIssue {
  code: RelationIssueCode;
  /** One sentence for business users, ready to display */
  detail: string;
}

export interface RelationPersonStatus {
  exists: boolean;
  resigned: boolean;
  name: string;
  statusName: string;
}

export type RelationPeopleStatus = Map<string, RelationPersonStatus>;

/** Comma-separated employee IDs → array of employee IDs */
export function parseUidList(csv: string | null | undefined): string[] {
  return String(csv ?? '')
    .split(',')
    .map((uid) => uid.trim())
    .filter(Boolean);
}

/**
 * Look up people status in bulk from the User table.
 *
 * [Why only the User table and not MDM] The list page checks hundreds of records at once; calling MDM per record cannot keep up;
 * and the write paths always run ensureInactiveUsersFromRaw before calculating status, which writes people into the User table.
 * Both sides rely on the User table, so reads and writes can reach the same answer. Employment status in the User table is maintained by the daily MDM
 * sync job.
 */
export async function loadRelationPeopleStatus(
  prisma: PrismaClient,
  uids: string[],
): Promise<RelationPeopleStatus> {
  const unique = Array.from(new Set(uids.filter(Boolean)));
  const result: RelationPeopleStatus = new Map();
  if (!unique.length) return result;

  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, displayName: true, employeeStatusName: true },
  });

  for (const user of users) {
    result.set(user.id, {
      exists: true,
      // The only source of departure rules in the system: @/lib/employeeStatus. Values outside the dictionary or missing count as unknown,
      // and to be safe are not flagged, so a new MDM status name does not wrongly flag a batch of relationships.
      resigned: getEmployeeStatus(user) === 'resigned',
      name: user.displayName || user.id,
      statusName: (user.employeeStatusName || '').trim(),
    });
  }
  for (const uid of unique) {
    if (!result.has(uid)) {
      result.set(uid, { exists: false, resigned: false, name: uid, statusName: '' });
    }
  }
  return result;
}

export interface RelationIssueInput {
  region?: string | null;
  city?: string | null;
  orgName?: string | null;
  department?: string | null;
  contactTitle?: string | null;
  contactName?: string | null;
  contactInfo?: string | null;
  priority?: string | null;
  maintainer?: string | null;
  filler?: string | null;
}

export interface RelationIssueOptions {
  isDuplicate?: boolean;
  /** Which records it duplicates (the detail page shows clickable record numbers); optional */
  duplicateWith?: number[];
  /** loadRelationPeopleStatus result; when omitted, people checks are skipped */
  people?: RelationPeopleStatus;
}

/** Collect every issue a relationship has (there may be several) */
export function collectRelationIssues(
  record: RelationIssueInput,
  opts: RelationIssueOptions = {},
): RelationIssue[] {
  if (isHqRecord(record)) return [];

  const issues: RelationIssue[] = [];

  const missing = REQUIRED_FIELDS_FOR_INFO_CHECK.filter(
    (field) => isBlankOrSlash((record as Record<string, unknown>)[field]),
  );
  if (missing.length) {
    issues.push({
      code: 'MISSING_FIELD',
      detail: `Missing required info: ${missing.map((f) => FIELD_LABELS[f] || f).join(', ')}`,
    });
  }

  if (opts.isDuplicate) {
    const withText = opts.duplicateWith?.length
      ? ` (duplicates relationship ${opts.duplicateWith.map((id) => `#${id}`).join(', ')} )`
      : '';
    issues.push({
      code: 'DUPLICATE',
      detail: `Duplicates another relationship: same organization, department, title and name${withText}`,
    });
  }

  if (opts.people) {
    const seen = new Set<string>();
    const checkPerson = (uid: string, roleLabel: string) => {
      if (seen.has(uid)) return;
      seen.add(uid);
      const person = opts.people!.get(uid);
      if (!person || !person.exists) {
        issues.push({ code: 'PERSON_NOT_FOUND', detail: `${roleLabel} ${uid} not found in the system` });
        return;
      }
      if (person.resigned) {
        issues.push({
          code: 'PERSON_RESIGNED',
          detail: `${roleLabel} ${person.name} has left the company${person.statusName ? ` (${person.statusName})` : ''}`,
        });
      }
    };
    parseUidList(record.maintainer).forEach((uid) => checkPerson(uid, 'Owner'));
    parseUidList(record.filler).forEach((uid) => checkPerson(uid, 'Filler'));
  }

  return issues;
}

const INFO_ISSUE_CODES = new Set<RelationIssueCode>(['MISSING_FIELD', 'DUPLICATE']);

/** Issue list → the single status stored in the DB (Incomplete Info > Owner Inactive > Normal) */
export function statusFromIssues(issues: RelationIssue[]): RelationStatus {
  if (!issues.length) return 'NORMAL';
  if (issues.some((issue) => INFO_ISSUE_CODES.has(issue.code))) return 'INFO_ANOMALY';
  return 'EMPLOYEE_ANOMALY';
}

// ── reevaluateRelationStatus: the single entry point for writing to the DB ──────────────────────────────
export interface ReevaluateInput extends RelationIssueInput {
  region: string;
  maintainer: string;
  filler: string;
  /** Kept for existing call sites; not used in the decision */
  stakeholderType?: string;
}

export interface ReevaluateOptions {
  isDuplicate?: boolean;
}

export async function reevaluateRelationStatus(
  prisma: PrismaClient,
  record: ReevaluateInput,
  opts?: ReevaluateOptions,
): Promise<RelationStatus> {
  // HQ relationships: no issue checks; always treated as normal
  if (isHqRegion(record.region)) return 'NORMAL';

  const people = await loadRelationPeopleStatus(prisma, [
    ...parseUidList(record.maintainer),
    ...parseUidList(record.filler),
  ]);

  return statusFromIssues(collectRelationIssues(record, { isDuplicate: opts?.isDuplicate, people }));
}
