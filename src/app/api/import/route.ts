// Web bulk import API — HQ accounts only.
//
// Two-step flow: a dryRun check first (read-only) → the client shows the report → after the user confirms, call again with dryRun=false.
// Both requests run the same precheckImportRows(), so "rows the check says can be imported" and "rows actually imported" always match.
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession, type SessionUser } from '@/lib/auth';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { normalizeRegionName, PRIORITY_OPTIONS, REGION_OPTIONS, isHqRegion, getRegionNameVariants } from '@/lib/constants';
import { splitList } from '@/lib/peopleFields';
import {
  validatePeopleScope,
  deriveRecordOrganizations,
  resolveOwnerOrgId,
  lookupEmployeesOrg,
  type EmployeeOrgInfo,
} from '@/lib/orgDerivation';
import { getEmployeeStatus } from '@/lib/employeeStatus';
import { nowLocal } from '@/lib/appTime';
import {
  reevaluateRelationStatus,
  checkDuplicateRelation,
  propagateDuplicateGroupStatus,
  buildDedupKey,
  normalizeDedupValue,
} from '@/lib/relationStatus';
import { ensureInactiveUsersFromRaw } from '@/lib/ensureInactiveUsers';
import { isMdmConfigured } from '@/lib/mdm';

// INITIAL_IMPORT_TOOL_START
// Used for the initial Excel import before launch: imports base relationship fields only, no historical interactions.
const INITIAL_IMPORT_COLUMN_MAP: Record<string, string> = {
  'Region': 'rowRegion',
  'region': 'rowRegion',
  'City': 'city',
  'city': 'city',
  'Organization': 'orgName',
  'Department': 'department',
  'Contact': 'contactName',
  'Name': 'contactName',
  'Contact Title': 'contactTitle',
  'Title': 'contactTitle',
  'title': 'contactTitle',
  'Contact Info': 'contactInfo',
  'Priority': 'priority',
  'Owner Employee ID': 'maintainer',
  'Owner ID': 'maintainer',
  'Filler Employee ID': 'filler',
  'Filler ID': 'filler',
  'Office': 'ownerOrgName',
  'Owner Team': 'ownerOrgName',
  'Notes': 'remark',
  // Older template headers, still accepted
  'Relationship Owner Org': 'ownerOrgName',
  'Owner Org': 'ownerOrgName',
  'Remarks': 'remark',
};

const REQUIRED_INITIAL_IMPORT_FIELDS = [
  'orgName',
  'contactName',
  'maintainer',
] as const;

const INITIAL_IMPORT_FIELD_LABELS: Record<string, string> = {
  rowRegion: 'Region',
  city: 'City',
  orgName: 'Organization',
  department: 'Department',
  contactName: 'Contact',
  contactTitle: 'Contact Title',
  contactInfo: 'Contact Info',
  priority: 'Priority',
  maintainer: 'Owner Employee ID',
  filler: 'Filler Employee ID',
  ownerOrgName: 'Office',
  remark: 'Notes',
};

type InitialImportField = 'rowRegion' | 'city' | 'orgName' | 'department' | 'contactName' | 'contactTitle' | 'contactInfo' | 'priority' | 'maintainer' | 'filler' | 'ownerOrgName' | 'remark';

type InitialImportData = Partial<Record<InitialImportField, string>>;

interface InitialImportFailure {
  rowNumber: number;
  reason: string;
}

function mapInitialImportRow(row: Record<string, unknown>) {
  const data: InitialImportData = {};

  for (const [header, value] of Object.entries(row)) {
    const fieldName = INITIAL_IMPORT_COLUMN_MAP[header] as InitialImportField | undefined;
    if (fieldName) data[fieldName] = String(value ?? '').trim();
  }

  return data;
}

function isEmptyInitialImportRow(data: InitialImportData) {
  return Object.values(data).every((value) => !String(value || '').trim());
}

function formatMissingFields(data: InitialImportData, fields: readonly string[]) {
  return fields
    .filter((field) => !String(data[field as InitialImportField] || '').trim())
    .map((field) => INITIAL_IMPORT_FIELD_LABELS[field] || field);
}

function normalizeImportBatchRegion(raw: string) {
  const region = normalizeRegionName(raw);
  return REGION_OPTIONS.includes(region) ? region : '';
}

// ── Check levels ──────────────────────────────────────────────────────────────────
// block: not written, must be fixed and re-uploaded; warn: written as usual, just flagged.
type IssueLevel = 'block' | 'warn';

interface PrecheckIssue {
  rowNumber: number;
  level: IssueLevel;
  code: string;
  message: string;
  orgName: string;
  contactName: string;
}

interface PrecheckedRow {
  rowNumber: number;
  data: InitialImportData;
  region: string;
  maintainerUids: string[];
  fillerUids: string[];
  blocked: boolean;
  /** Which local office this relationship ends up under (a value typed in Excel wins, otherwise derived from the owner employee ID) */
  orgLabel: string;
  /** Whether the org name was typed in Excel or derived by the system */
  orgFromExcel: boolean;
}

// ── Org confirmation ─────────────────────────────────────────────────────────────────
// Import attaches relationships to "region + local office". An org missing from the org dictionary would leave ownerOrgId empty,
// making the relationship invisible in org filters and dashboards, so the check step lists the orgs to be used,
// which exist and which need creating, and the user confirms before importing.
interface OrgPlanItem {
  key: string;
  region: string;
  orgName: string;
  rowCount: number;
  source: 'excel' | 'derived' | 'mixed';
  status: 'existing' | 'new';
  orgDictId: number | null;
}

interface OrgPlan {
  items: OrgPlanItem[];
  /** Rows where no org name could be derived (empty when the owner has an issue or has left) */
  unknownRows: number;
  /** Existing orgs in each region's dictionary, for the client's "map to an existing org" dropdown */
  optionsByRegion: Record<string, string[]>;
}

type OrgDecisionAction = 'create' | 'map' | 'skip';

interface OrgDecision {
  region: string;
  orgName: string;
  action: OrgDecisionAction;
  mapTo?: string;
}

function orgPlanKey(region: string, orgName: string) {
  return `${region}||${orgName}`;
}

interface PrecheckSummary {
  totalRows: number;
  emptyRows: number;
  importableRows: number;
  blockedRows: number;
  warnedRows: number;
  hqRows: number;
  nonHqRows: number;
  uniqueMaintainers: number;
  newUsers: number;
  coMaintainedRows: number;
  /** MDM Employee IDs MDM cannot find that only have an empty placeholder account in Interorbit */
  unverifiedPeople: number;
  newOrgs: number;
  existingOrgs: number;
}

interface PrecheckResult {
  rows: PrecheckedRow[];
  issues: PrecheckIssue[];
  summary: PrecheckSummary;
  empMap: Map<string, EmployeeOrgInfo>;
  orgPlan: OrgPlan;
}

// Both the client table and the downloadable list use this data; long files are truncated so the response does not blow up
const MAX_ISSUES_RETURNED = 2000;

const DB_IN_CHUNK = 500;

function chunked<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Different owners = regions maintaining it separately, which is normal; only identical owners count as a duplicate. */
function buildStrictDedupKey(looseKey: string, maintainerUids: string[]) {
  return `${looseKey}||${[...maintainerUids].sort().join(',')}`;
}

function looseKeyOf(fields: { region: string; orgName: string; department: string; contactTitle: string; contactName: string }) {
  return buildDedupKey(fields);
}

/**
 * Checks the whole file. Apart from three bulk queries (employees, existing accounts, duplicate candidates) it is pure computation,
 * with no per-row MDM calls.
 */
async function precheckImportRows(
  rawRows: Record<string, unknown>[],
  startRowNumber: number,
  user: SessionUser,
): Promise<PrecheckResult> {
  const issues: PrecheckIssue[] = [];
  const rows: PrecheckedRow[] = [];
  let emptyRows = 0;

  // ── 1. Map each row (pure computation)──
  const mapped: PrecheckedRow[] = [];
  for (let i = 0; i < rawRows.length; i += 1) {
    const data = mapInitialImportRow(rawRows[i]);
    if (isEmptyInitialImportRow(data)) {
      emptyRows += 1;
      continue;
    }
    mapped.push({
      rowNumber: startRowNumber + i,
      data,
      region: normalizeImportBatchRegion(data.rowRegion || ''),
      maintainerUids: splitList(data.maintainer || ''),
      fillerUids: splitList(data.filler || ''),
      blocked: false,
      orgLabel: '',
      orgFromExcel: false,
    });
  }

  // ── 2. Resolve employees in bulk: query once for the whole file and reuse ──
  const allUids = Array.from(new Set(mapped.flatMap((m) => [...m.maintainerUids, ...m.fillerUids])));
  const empMap: Map<string, EmployeeOrgInfo> = allUids.length
    ? await lookupEmployeesOrg(prisma, allUids)
    : new Map();

  const existingUserIds = new Set<string>();
  for (const chunk of chunked(allUids, DB_IN_CHUNK)) {
    const found = await prisma.user.findMany({ where: { id: { in: chunk } }, select: { id: true } });
    for (const u of found) existingUserIds.add(u.id);
  }

  // ── 3. Fetch duplicate candidates in bulk: pull by organization name once and compare in memory ──
  const orgNames = Array.from(new Set(
    mapped.map((m) => normalizeDedupValue(m.data.orgName)).filter(Boolean),
  ));
  const existingByStrictKey = new Map<string, number>();
  const existingLooseKeys = new Set<string>();
  for (const chunk of chunked(orgNames, DB_IN_CHUNK)) {
    const found = await prisma.prmRecord.findMany({
      where: { isDeleted: false, orgName: { in: chunk } },
      select: {
        id: true, region: true, orgName: true, department: true,
        contactTitle: true, contactName: true, maintainer: true,
      },
    });
    for (const r of found) {
      const loose = looseKeyOf({
        region: r.region, orgName: r.orgName, department: r.department,
        contactTitle: r.contactTitle, contactName: r.contactName,
      });
      existingLooseKeys.add(loose);
      const strict = buildStrictDedupKey(loose, r.maintainer.split(',').filter(Boolean));
      if (!existingByStrictKey.has(strict)) existingByStrictKey.set(strict, r.id);
    }
  }

  // MDM not configured, or not one employee ID in the file matched MDM: most likely MDM was unreachable this time,
  // so downgrade "MDM cannot find this person" to a warning, otherwise the whole file would be blocked.
  const mdmHitCount = allUids.filter((uid) => empMap.get(uid)?.evidence === 'mdm').length;
  const mdmAvailable = isMdmConfigured() && mdmHitCount > 0;
  const unverifiedLevel: IssueLevel = mdmAvailable ? 'block' : 'warn';
  const unverifiedSuffix = mdmAvailable ? '; please check the employee ID' : ' (MDM was unreachable this time, so it was not blocked; please confirm yourself)';

  // ── 4. Judge each row ──
  const seenStrictKeys = new Map<string, number>();
  const seenLooseKeys = new Set<string>();
  let hqRows = 0;
  let coMaintainedRows = 0;
  const warnedRowNumbers = new Set<number>();

  for (const row of mapped) {
    const { rowNumber, data } = row;
    const orgName = data.orgName || '';
    const contactName = data.contactName || '';
    const add = (level: IssueLevel, code: string, message: string) => {
      issues.push({ rowNumber, level, code, message, orgName, contactName });
      if (level === 'block') row.blocked = true;
      else warnedRowNumbers.add(rowNumber);
    };

    // 🔴 Required
    const missingLabels = formatMissingFields(data, REQUIRED_INITIAL_IMPORT_FIELDS);
    if (missingLabels.length > 0) {
      add('block', 'MISSING_REQUIRED', `Missing required fields: ${missingLabels.join(', ')}`);
    }

    // 🔴 Region: block if empty or unrecognized; never clear it silently
    const rawRegion = (data.rowRegion || '').trim();
    if (!row.region) {
      add('block', 'INVALID_REGION', rawRegion
        ? `Region "${rawRegion}" is not recognized. Valid values: ${REGION_OPTIONS.join(', ')}`
        : 'Missing region (enter "HQ" for HQ relationships)');
    }

    const isHq = isHqRegion(row.region);
    if (isHq) hqRows += 1;

    // 🔴 Owner employee ID not found (it decides who owns and who can see the relationship; if wrong, the data is useless)
    // 🟡 Filler employee ID not found (only records who entered it; does not affect visibility)
    const unknownMaintainers = row.maintainerUids.filter((uid) => !empMap.get(uid)?.exists);
    if (unknownMaintainers.length > 0) {
      add('block', 'UNKNOWN_MAINTAINER', `Owner employee IDs not found in the system or MDM: ${unknownMaintainers.join(', ')}`);
    }
    const unknownFillers = row.fillerUids.filter((uid) => !empMap.get(uid)?.exists);
    if (unknownFillers.length > 0) {
      add('warn', 'UNKNOWN_FILLER', `Filler employee IDs not found: ${unknownFillers.join(', ')}`);
    }

    // 🔴 / 🟡 MDM cannot find the person; Interorbit only has an empty placeholder account (most likely auto-created by an earlier import with a wrong ID).
    // This kind of "existence" does not count, otherwise a wrong ID imported once would pass every future check.
    const unverifiedMaintainers = row.maintainerUids.filter((uid) => empMap.get(uid)?.evidence === 'user-empty');
    if (unverifiedMaintainers.length > 0) {
      add(unverifiedLevel, 'UNVERIFIED_MAINTAINER', `Owner employee IDs not found in MDM (the system only has an auto-created empty account): ${unverifiedMaintainers.join(', ')}${unverifiedSuffix}`);
    }
    const unverifiedFillers = row.fillerUids.filter((uid) => empMap.get(uid)?.evidence === 'user-empty');
    if (unverifiedFillers.length > 0) {
      add('warn', 'UNVERIFIED_FILLER', `Filler employee IDs not found in MDM (the system only has an auto-created empty account): ${unverifiedFillers.join(', ')}`);
    }

    // 🟡 Left company
    const resigned = [...row.maintainerUids, ...row.fillerUids].filter((uid) => {
      const emp = empMap.get(uid);
      return emp?.exists && getEmployeeStatus({ employeeStatusName: emp.employeeStatusName }) === 'resigned';
    });
    if (resigned.length > 0) {
      add('warn', 'RESIGNED_EMPLOYEE', `Employee IDs that have left the company: ${resigned.join(', ')}`);
    }

    // 🔴 Duplicate: only when region + organization + department + title + name + owner are all identical
    if (row.region && orgName && contactName) {
      const loose = looseKeyOf({
        region: row.region, orgName, department: data.department || '',
        contactTitle: data.contactTitle || '', contactName,
      });
      const strict = buildStrictDedupKey(loose, row.maintainerUids);

      const dupRowNumber = seenStrictKeys.get(strict);
      const dupRecordId = existingByStrictKey.get(strict);
      if (dupRowNumber !== undefined) {
        add('block', 'DUPLICATE_IN_FILE', `Exact duplicate of row  ${dupRowNumber}  in this file (including owner)`);
      } else if (dupRecordId !== undefined) {
        add('block', 'DUPLICATE_IN_DB', `Duplicate of an existing relationship (record  ${dupRecordId} , including owner)`);
      } else if (existingLooseKeys.has(loose) || seenLooseKeys.has(loose)) {
        // The same contact maintained separately by different regions is normal; only report the count in the summary
        coMaintainedRows += 1;
      }

      if (dupRowNumber === undefined) seenStrictKeys.set(strict, rowNumber);
      seenLooseKeys.add(loose);
    }

    // 🟡 Priority
    if (data.priority && !PRIORITY_OPTIONS.includes(data.priority)) {
      add('warn', 'INVALID_PRIORITY', `Priority "${data.priority}" is not a valid value and will be cleared on import`);
    }

    // 🟡 Non-HQ relationship with missing fields → it will be flagged as Incomplete Info after import (HQ relationships are exempt, no warning)
    // Rows with a wrong region are already blocked and cannot be judged HQ or not, so this warning is not added on top
    if (row.region && !isHq) {
      const sparse = (['city', 'contactTitle', 'contactInfo'] as const)
        .filter((f) => !String(data[f] || '').trim())
        .map((f) => INITIAL_IMPORT_FIELD_LABELS[f]);
      if (sparse.length > 0) {
        add('warn', 'INFO_ANOMALY_EXPECTED', `${sparse.join(', ')} empty; the record will be flagged as Incomplete Info after import`);
      }
    }

    // People scope check consistent with creating a relationship (HQ only checks the owner is not empty; pure computation, no IO)
    const scopeCheck = await validatePeopleScope(prisma, user, row.maintainerUids, row.fillerUids, {
      recordRegion: row.region,
    });
    if (!scopeCheck.valid) {
      add('block', 'PEOPLE_SCOPE', scopeCheck.errors.join('; '));
    }

    // Which local office this relationship attaches to. empMap already covers every employee ID in the file,
    // so this derivation is pure computation and uses the same function as the real import, with the same result.
    const derived = await deriveRecordOrganizations(prisma, row.maintainerUids, empMap, {
      fillerUids: row.fillerUids,
      recordRegion: row.region,
    });
    row.orgFromExcel = Boolean(data.ownerOrgName);
    row.orgLabel = String(data.ownerOrgName || derived.maintainerOrg || '').split(',')[0].trim();

    // 🟡 Excel has no relationship owner org: it is a required manual choice when creating a relationship, but on import it can only be
    // derived from the owner employee ID as a fallback, which may be wrong, so flag it clearly (HQ relationships do not need it, no warning)
    if (!data.ownerOrgName && row.region && !isHqRegion(row.region)) {
      add('warn', 'OWNER_ORG_DERIVED', row.orgLabel
        ? `No relationship owner org given; it will be derived from the owner employee ID as "${row.orgLabel}". You can change it in Org confirmation below`
        : 'No relationship owner org given and none could be derived from the owner employee ID; the record will not be linked to any org');
    }

    rows.push(row);
  }

  const importable = rows.filter((r) => !r.blocked);

  // ── 5. Org confirmation: collect the local offices this batch uses and compare with the dictionary ──
  // Only rows that will be imported; blocked rows are recalculated when fixed and re-uploaded.
  const orgAgg = new Map<string, { region: string; orgName: string; rowCount: number; fromExcel: number; fromDerived: number }>();
  let orgUnknownRows = 0;
  for (const row of importable) {
    if (!row.region || !row.orgLabel) {
      orgUnknownRows += 1;
      continue;
    }
    const key = orgPlanKey(row.region, row.orgLabel);
    const item = orgAgg.get(key) || { region: row.region, orgName: row.orgLabel, rowCount: 0, fromExcel: 0, fromDerived: 0 };
    item.rowCount += 1;
    if (row.orgFromExcel) item.fromExcel += 1;
    else item.fromDerived += 1;
    orgAgg.set(key, item);
  }

  // The dictionary may store a region alias (CA / California), so include all aliases when querying
  const planRegions = Array.from(new Set(Array.from(orgAgg.values()).map((item) => item.region)));
  const regionVariants = new Map<string, string[]>(planRegions.map((zq) => [zq, getRegionNameVariants(zq)]));
  const allVariants = Array.from(new Set(Array.from(regionVariants.values()).flat()));
  const dictRows = allVariants.length > 0
    ? await prisma.orgDict.findMany({
      where: { region: { in: allVariants }, isActive: true },
      select: { id: true, region: true, orgName: true },
      orderBy: [{ sortOrder: 'asc' }, { orgName: 'asc' }],
    })
    : [];
  const dictByKey = new Map(dictRows.map((d) => [orgPlanKey(d.region, d.orgName), d]));

  const optionsByRegion: Record<string, string[]> = {};
  for (const zq of planRegions) {
    const variants = new Set(regionVariants.get(zq) || [zq]);
    optionsByRegion[zq] = Array.from(new Set(
      dictRows.filter((d) => variants.has(d.region)).map((d) => d.orgName),
    ));
  }

  const orgItems: OrgPlanItem[] = Array.from(orgAgg.entries()).map(([key, item]): OrgPlanItem => {
    const hit = (regionVariants.get(item.region) || [item.region])
      .map((variant) => dictByKey.get(orgPlanKey(variant, item.orgName)))
      .find(Boolean);
    return {
      key,
      region: item.region,
      orgName: item.orgName,
      rowCount: item.rowCount,
      source: item.fromExcel > 0 && item.fromDerived > 0 ? 'mixed' : item.fromExcel > 0 ? 'excel' : 'derived',
      status: hit ? 'existing' : 'new',
      orgDictId: hit?.id ?? null,
    };
  }).sort((a, b) => (a.status === b.status
    ? (b.rowCount - a.rowCount || a.region.localeCompare(b.region))
    : a.status === 'new' ? -1 : 1));

  const orgPlan: OrgPlan = { items: orgItems, unknownRows: orgUnknownRows, optionsByRegion };

  const summary: PrecheckSummary = {
    totalRows: rawRows.length,
    emptyRows,
    importableRows: importable.length,
    blockedRows: rows.length - importable.length,
    warnedRows: warnedRowNumbers.size,
    hqRows,
    nonHqRows: rows.length - hqRows,
    uniqueMaintainers: new Set(rows.flatMap((r) => r.maintainerUids)).size,
    newUsers: allUids.filter((uid) => !existingUserIds.has(uid) && empMap.get(uid)?.exists).length,
    coMaintainedRows,
    unverifiedPeople: allUids.filter((uid) => empMap.get(uid)?.evidence === 'user-empty').length,
    newOrgs: orgItems.filter((item) => item.status === 'new').length,
    existingOrgs: orgItems.filter((item) => item.status === 'existing').length,
  };

  return { rows, issues, summary, empMap, orgPlan };
}

function serializeIssues(issues: PrecheckIssue[]) {
  const blocked = issues.filter((i) => i.level === 'block');
  const warned = issues.filter((i) => i.level === 'warn');
  return {
    blocked: blocked.slice(0, MAX_ISSUES_RETURNED),
    warned: warned.slice(0, MAX_ISSUES_RETURNED),
    blockedTruncated: Math.max(0, blocked.length - MAX_ISSUES_RETURNED),
    warnedTruncated: Math.max(0, warned.length - MAX_ISSUES_RETURNED),
  };
}
// INITIAL_IMPORT_TOOL_END

// POST /api/import - Initial Excel import of base relationships (dryRun=true only checks, no writes)
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();

  try {
    const user = await getSession();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    if (user.isMock) {
      return NextResponse.json({ error: 'Demo accounts cannot bulk import' }, { status: 403 });
    }
    if (user.role !== 'HQ') {
      return NextResponse.json({ error: 'Only HQ accounts can bulk import' }, { status: 403 });
    }

    const body = await request.json();
    const rows: Record<string, unknown>[] = body.rows;
    const dryRun = body.dryRun === true;
    const startRowNumber = Number.isInteger(Number(body.startRowNumber))
      ? Math.max(2, Number(body.startRowNumber))
      : 2;

    if (!rows || !Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json({ error: 'No data to import' }, { status: 400 });
    }

    const importBatchId = String(body.importBatchId || '').trim() || `initial-${randomUUID()}`;

    // The user's choice in the check report for orgs missing from the dictionary: create / map to existing / leave unlinked.
    // If omitted, keep the old behavior (no dictionary entry, ownerOrgId left empty).
    const orgDecisions: OrgDecision[] = Array.isArray(body.orgDecisions)
      ? (body.orgDecisions as unknown[]).map((raw) => {
        const item = (raw || {}) as Record<string, unknown>;
        const action = String(item.action || '');
        return {
          region: String(item.region || '').trim(),
          orgName: String(item.orgName || '').trim(),
          action: (action === 'create' || action === 'map' || action === 'skip' ? action : 'skip') as OrgDecisionAction,
          mapTo: String(item.mapTo || '').trim() || undefined,
        };
      })
      : [];

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: Record<string, unknown>) => {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
          } catch {
            /* connection closed */
          }
        };

        send({ type: 'start', total: rows.length, dryRun });

        // ── Check step: dryRun and the real import run the same code ──
        send({ type: 'resolving' });
        let precheck: PrecheckResult;
        try {
          precheck = await precheckImportRows(rows, startRowNumber, user);
        } catch (error) {
          send({ type: 'error', message: error instanceof Error ? error.message : 'Check failed' });
          controller.close();
          return;
        }

        if (dryRun) {
          send({
            type: 'report',
            importBatchId,
            summary: precheck.summary,
            orgPlan: precheck.orgPlan,
            ...serializeIssues(precheck.issues),
          });
          controller.close();
          return;
        }

        // ── Write step: only rows that passed the check ──
        const importable = precheck.rows.filter((r) => !r.blocked);
        const failures: InitialImportFailure[] = [];
        const warnings: string[] = [];
        let successCount = 0;
        let processed = 0;

        // Blocked rows are merged into one skip list by row number. This is the check that was just re-run,
        // so duplicates that appeared in the database after the check also show up here.
        const skippedByRow = new Map<number, string[]>();
        for (const issue of precheck.issues) {
          if (issue.level !== 'block') continue;
          const list = skippedByRow.get(issue.rowNumber);
          if (list) list.push(issue.message);
          else skippedByRow.set(issue.rowNumber, [issue.message]);
        }
        const skipped: InitialImportFailure[] = Array.from(skippedByRow.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([rowNumber, messages]) => ({ rowNumber, reason: messages.join('; ') }));

        if (importable.length === 0) {
          send({
            type: 'done', importBatchId, processedRows: 0, successCount: 0,
            failedCount: 0, skippedCount: skipped.length,
            warnings, failures: [], skipped: skipped.slice(0, MAX_ISSUES_RETURNED),
            aborted: false,
          });
          controller.close();
          return;
        }

        // Create inactive accounts for owners/fillers: use the zero-padded employee ID so it matches the ID stored on the record
        const importUids = Array.from(new Set(importable.flatMap((r) => [...r.maintainerUids, ...r.fillerUids])));
        if (importUids.length > 0) {
          try {
            await ensureInactiveUsersFromRaw(prisma, importUids.join(','));
          } catch (error) {
            send({ type: 'error', message: error instanceof Error ? error.message : 'Couldn’t fill in owner accounts' });
          }
        }

        // ── Org placement: for orgs confirmed in the report, create what needs creating and map what needs mapping ──
        // Only orgs that appeared in the check report count; any other keys from the client are ignored.
        const orgResolution = new Map<string, { orgDictId: number | null; finalLabel: string }>();
        const createdOrgs: string[] = [];
        const orgDecisionErrors: string[] = [];

        for (const item of precheck.orgPlan.items) {
          if (item.status === 'existing' && item.orgDictId !== null) {
            orgResolution.set(item.key, { orgDictId: item.orgDictId, finalLabel: item.orgName });
          }
        }

        for (const decision of orgDecisions) {
          const item = precheck.orgPlan.items.find(
            (candidate) => candidate.key === orgPlanKey(decision.region, decision.orgName) && candidate.status === 'new',
          );
          if (!item || decision.action === 'skip') continue;

          try {
            if (decision.action === 'map') {
              if (!decision.mapTo) continue;
              const target = await prisma.orgDict.findFirst({
                where: {
                  region: { in: getRegionNameVariants(item.region) },
                  orgName: decision.mapTo,
                  isActive: true,
                },
                select: { id: true, orgName: true },
              });
              if (target) {
                orgResolution.set(item.key, { orgDictId: target.id, finalLabel: target.orgName });
              } else {
                orgDecisionErrors.push(`Org "${item.region} / ${item.orgName}" was to be mapped to "${decision.mapTo}", which no longer exists; not linked this time`);
              }
              continue;
            }

            // create: restore an inactive org of the same name in the dictionary if there is one, otherwise create it
            const existingOrg = await prisma.orgDict.findFirst({
              where: { region: item.region, orgName: item.orgName },
              select: { id: true, isActive: true },
            });
            if (existingOrg) {
              if (!existingOrg.isActive) {
                await prisma.orgDict.update({ where: { id: existingOrg.id }, data: { isActive: true } });
                createdOrgs.push(`${item.region} / ${item.orgName} (restored from inactive)`);
              }
              orgResolution.set(item.key, { orgDictId: existingOrg.id, finalLabel: item.orgName });
              continue;
            }

            const maxSort = await prisma.orgDict.findFirst({
              where: { region: item.region },
              orderBy: { sortOrder: 'desc' },
              select: { sortOrder: true },
            });
            const created = await prisma.orgDict.create({
              data: {
                region: item.region,
                orgName: item.orgName,
                sortOrder: (maxSort?.sortOrder || 0) + 1,
                isActive: true,
              },
              select: { id: true },
            });
            orgResolution.set(item.key, { orgDictId: created.id, finalLabel: item.orgName });
            createdOrgs.push(`${item.region} / ${item.orgName}`);
          } catch (error) {
            orgDecisionErrors.push(
              `Org "${item.region} / ${item.orgName}" failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
            );
          }
        }

        if (createdOrgs.length > 0 || orgDecisionErrors.length > 0) {
          send({ type: 'orgs', created: createdOrgs, errors: orgDecisionErrors });
        }

        send({ type: 'importing', total: importable.length });

        for (const row of importable) {
          if (request.signal.aborted) break;
          const { rowNumber, data, region } = row;

          try {
            const maintainerUidsCsv = row.maintainerUids.join(',');
            const fillerUidsCsv = row.fillerUids.join(',');

            const priority = data.priority && PRIORITY_OPTIONS.includes(data.priority) ? data.priority : '';

            const dedupFields = {
              region,
              orgName: data.orgName || '',
              department: data.department || '',
              contactTitle: data.contactTitle || '',
              contactName: data.contactName || '',
            };

            const [orgDerivation, isDuplicate] = await Promise.all([
              deriveRecordOrganizations(prisma, row.maintainerUids, precheck.empMap, {
                fillerUids: row.fillerUids,
                recordRegion: region,
              }),
              checkDuplicateRelation(prisma, dedupFields),
            ]);

            // maintainerOrg(the owner's org) is always derived from the employee ID, same as creating a relationship; Excel does not override it.
            // Excel "Relationship Owner Org" only decides ownerOrgId: a result the user confirmed in the check report wins,
            // otherwise fall back to looking up the name in the dictionary.
            const maintainerOrg = orgDerivation.maintainerOrg;
            const resolution = row.orgLabel ? orgResolution.get(orgPlanKey(region, row.orgLabel)) : undefined;
            const [ownerOrgId, relationStatus] = await Promise.all([
              resolution
                ? Promise.resolve(resolution.orgDictId)
                : resolveOwnerOrgId(prisma, region, row.orgLabel),
              reevaluateRelationStatus(prisma, {
                stakeholderType: '',
                maintainer: maintainerUidsCsv,
                filler: fillerUidsCsv,
                region,
                city: data.city || '',
                orgName: data.orgName || '',
                department: data.department || '',
                contactTitle: data.contactTitle || '',
                contactName: data.contactName || '',
                contactInfo: data.contactInfo || '',
                priority,
              }, { isDuplicate }),
            ]);

            await prisma.prmRecord.create({
              data: {
                stakeholderType: '',
                adminLevel: '',
                targetCategoryId: null,
                city: data.city || '',
                orgName: data.orgName || '',
                department: data.department || '',
                contactTitle: data.contactTitle || '',
                titleLevel: '',
                contactName: data.contactName || '',
                contactInfo: data.contactInfo || '',
                priority,
                maintainer: maintainerUidsCsv,
                filler: fillerUidsCsv,
                maintainerOrg: maintainerOrg || '',
                maintainerOrgId: null,
                ownerOrgId,
                region,
                remark: data.remark || '',
                latestInteractionDate: '',
                interactionDateDt: null,
                latestInteractionRecord: '',
                latestInteractionFeedback: '',
                totalInteractions: 0,
                lastConfirmedAt: nowLocal(),
                importBatchId,
                relationStatus,
                maintainerDerivedRegionCode: orgDerivation.maintainerDerivedRegionCode,
                maintainerDerivedRegionName: orgDerivation.maintainerDerivedRegionName,
                maintainerMilitaryBranchCode: orgDerivation.maintainerMilitaryBranchCode,
                maintainerMilitaryBranchName: orgDerivation.maintainerMilitaryBranchName,
                maintainerSecondaryOrgCode: orgDerivation.maintainerSecondaryOrgCode,
                maintainerSecondaryOrgName: orgDerivation.maintainerSecondaryOrgName,
              },
            });

            if (isDuplicate) {
              await propagateDuplicateGroupStatus(prisma, dedupFields);
            }

            successCount += 1;
          } catch (error) {
            failures.push({
              rowNumber,
              reason: error instanceof Error ? error.message : 'Unknown error',
            });
          } finally {
            processed += 1;
            send({ type: 'progress', processed, total: importable.length, success: successCount, failed: failures.length });
          }
        }

        for (const issue of precheck.issues) {
          if (issue.level === 'warn') warnings.push(`Row  ${issue.rowNumber} : ${issue.message}`);
        }

        send({
          type: 'done',
          importBatchId,
          createdOrgs,
          orgErrors: orgDecisionErrors,
          processedRows: processed,
          successCount,
          failedCount: failures.length,
          skippedCount: skipped.length,
          warnings: warnings.slice(0, MAX_ISSUES_RETURNED),
          failures: failures.slice(0, MAX_ISSUES_RETURNED),
          skipped: skipped.slice(0, MAX_ISSUES_RETURNED),
          aborted: request.signal.aborted,
        });
        controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
      },
    });
  } catch (error) {
    console.error('Import failed:', error);
    return NextResponse.json({ error: publicErrorMessage('Import failed', error) }, { status: 500 });
  }
}
