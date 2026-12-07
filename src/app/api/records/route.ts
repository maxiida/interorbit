import { SEGMENTS, SEGMENT_GROUPS, segmentGroupOf, storedNamesFor, toSegment } from '@/lib/segments';
import { getDecisionBucket } from '@/lib/dashboard/utils';
import { PRIORITY_OPTIONS } from '@/lib/constants';
import { performance } from 'node:perf_hooks';
import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getSession, buildPermissionFilter, buildHqPersonalFilter } from '@/lib/auth';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { MOCK_RECORDS } from '@/lib/mock/records';
import { relationshipFields, withRelationshipFields } from '@/lib/relationshipView';
import { CONTACT_LEVELS, RELATIONSHIP_STRENGTHS, TYPE_GROUPS } from '@/lib/relationshipModel';
import { MOCK_ROLE_COOKIE, filterByMockRole, parseMockRole } from '@/lib/mockRole';
import { decorateMockRecord } from '@/lib/mock/recordDisplay';
import { createMockRecord, listMockInteractions, listMockRecords } from '@/lib/mock/runtimeStore';
import { classification } from '@/server/ai';
import { DEFAULT_TARGET_OPTIONS, INSUFFICIENT_INFO_LABEL } from '@/server/ai/classification/service';
import { deriveMaintainerOrgFields } from '@/lib/maintainerDerivedFields';
import { getCurrentQuarterStart, isUpdatedThisQuarter } from '@/lib/quarterUtils';
import { parsePeopleField } from '@/lib/peopleFields';
import { validatePeopleScope, deriveRecordOrganizations, buildMaintainerOrgDisplayFromStoredFields } from '@/lib/orgDerivation';
import { reevaluateRelationStatus, checkDuplicateRelation, buildDedupKey, propagateDuplicateGroupStatus, collectRelationIssues, statusFromIssues, loadRelationPeopleStatus } from '@/lib/relationStatus';
import { getClassifyStage, insufficientInfoWhere, unclassifiedWhere } from '@/lib/classifyStage';
import type { AiClassifyResult, AiClassifyResponse } from '@/lib/ai/types';
import { getLocalParts, getLocalQuarterRange, nowLocal, parseLocalDate } from '@/lib/appTime';
import { buildInteractionCreateChanges } from '@/lib/interactionAudit';
import { ensureInactiveUsersFromRaw } from '@/lib/ensureInactiveUsers';
import { relationshipColumnsFromInput, relationshipSourceFromRow } from '@/lib/relationshipPersist';
import { isRegionRole } from '@/lib/userRole';
import { getRegionNameVariants, normalizeRegionName, HQ_REGION } from '@/lib/constants';

async function resolveUidsToNames(uidStr: string): Promise<string> {
  return (await parsePeopleField(prisma, uidStr)).names;
}

// ── Automatic classification fallback ──────────────────────────────────────────────────────────────

const CLASSIFY_FIELDS: ReadonlyArray<keyof AiClassifyResult> = [
  'stakeholderType', 'targetCategoryList', 'adminLevel', 'titleLevel', 'region',
];

function displayTargetCategoryList(record: { stakeholderType?: string | null; targetCategory?: { name: string } | null }) {
  if (record.targetCategory?.name === INSUFFICIENT_INFO_LABEL) return '';
  if (record.targetCategory?.name) return record.targetCategory.name;
  return '';
}

function toDateOnlyText(date: Date) {
  const parts = getLocalParts(date);
  return [
    String(parts.year),
    String(parts.month).padStart(2, '0'),
    String(parts.day).padStart(2, '0'),
  ].join('-');
}

function isInteractionInCurrentQuarter(log: { date?: string | Date | null; dateDt?: string | Date | null }) {
  const range = getLocalQuarterRange(nowLocal());
  const interactionDate = parseLocalDate(log.dateDt || log.date);
  return !!interactionDate && interactionDate >= range.start && interactionDate < range.end;
}

interface ClassifyMeta {
  triggered: boolean;
  skipped?: boolean;
  reason?: string;
  sources?: AiClassifyResponse['meta']['sources'];
  warnings?: string[];
  requiresManualReview?: boolean;
  classificationStatus?: AiClassifyResponse['meta']['classificationStatus'];
  classificationWarning?: string;
  manualReviewReason?: string;
  techFailedReason?: string;
  usedModel?: string | null;
  elapsedMs?: number;
  error?: string;
}

async function tryAutoClassify(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: Record<string, any>,
  userRole?: string,
  userRegion?: string,
): Promise<{ meta: ClassifyMeta; patch: Partial<AiClassifyResult> }> {
  const allFilled = CLASSIFY_FIELDS.every((f) => Boolean(body[f]));
  if (allFilled) {
    return { meta: { triggered: false }, patch: {} };
  }

  const city = String(body.city || '').trim();
  const orgName = String(body.orgName || '').trim();
  if (!city || !orgName) {
    return {
      meta: { triggered: false, skipped: true, reason: 'city  or orgName is empty; cannot classify automatically' },
      patch: {},
    };
  }

  let targetOptions: string[];
  try {
    const targets = await prisma.targetCategory.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: { name: true },
    });
    targetOptions = targets.length ? targets.map((t) => t.name) : [...DEFAULT_TARGET_OPTIONS];
  } catch {
    targetOptions = [...DEFAULT_TARGET_OPTIONS];
  }

  const startedAt = performance.now();
  try {
    const result = await classification.analyzeRecordClassification(
      {
        city,
        orgName: String(body.orgName || ''),
        department: String(body.department || ''),
        contactTitle: String(body.contactTitle || ''),
        contactName: String(body.contactName || ''),
        contactInfo: String(body.contactInfo || ''),
        maintainerOrg: String(body.maintainerOrg || ''),
        remark: String(body.remark || ''),
      },
      // Main save path: cap the AI timeout so a hung gateway degrades fast to TECH_FAILED without blocking the save
      { role: userRole, userRegion: userRegion || '', targetOptions, timeoutMs: 15_000 },
    );
    const elapsedMs = performance.now() - startedAt;

    const patch: Partial<AiClassifyResult> = {};
    if (result.meta.classificationStatus !== 'TECH_FAILED') {
      for (const field of CLASSIFY_FIELDS) {
        if (!body[field] && result.data[field]) {
          patch[field] = result.data[field];
        }
      }
    }

    return {
      meta: {
        triggered: true,
        sources: result.meta.sources,
        warnings: result.meta.warnings,
        requiresManualReview: result.meta.requiresManualReview,
        classificationStatus: result.meta.classificationStatus,
        classificationWarning: result.meta.classificationWarning,
        manualReviewReason: result.meta.manualReviewReason,
        techFailedReason: result.meta.techFailedReason,
        usedModel: result.meta.usedModel,
        elapsedMs,
      },
      patch,
    };
  } catch (error) {
    const elapsedMs = performance.now() - startedAt;
    return {
      meta: {
        triggered: true,
        error: error instanceof Error ? error.message : String(error),
        classificationStatus: 'TECH_FAILED',
        techFailedReason: error instanceof Error ? error.message : String(error),
        elapsedMs,
      },
      patch: {},
    };
  }
}

// GET /api/records - list records
const MAX_PAGE_SIZE = 200;

/** page >= 1 and 1 <= pageSize <= MAX_PAGE_SIZE; anything unparseable falls back to the defaults. */
function readPaging(searchParams: URLSearchParams) {
  const page = Number.parseInt(searchParams.get('page') || '', 10);
  const pageSize = Number.parseInt(searchParams.get('pageSize') || '', 10);
  return {
    page: Number.isFinite(page) && page > 0 ? page : 1,
    pageSize: Number.isFinite(pageSize) && pageSize > 0 ? Math.min(pageSize, MAX_PAGE_SIZE) : 30,
  };
}

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
    const { searchParams } = new URL(request.url);
    const keyword  = (searchParams.get('keyword')  || '').toLowerCase();
    const region   = searchParams.get('region')   || '';
    const stakeholderType = searchParams.get('stakeholderType') || '';
    const adminLevel = searchParams.get('adminLevel') || '';
    const targetCategoryList = searchParams.get('targetCategoryList') || '';
    const segmentGroup = searchParams.get('segmentGroup') || '';
    const city = searchParams.get('city') || '';
    const ownerOrgName = searchParams.get('ownerOrgName') || '';
    const titleLevel = searchParams.get('titleLevel') || '';
    const sortField = searchParams.get('sortField') || 'updatedAt';
    const sortDirection = searchParams.get('sortOrder') === 'asc' ? 1 : -1;
    const priority = searchParams.get('priority') || '';
    const displayStatus = searchParams.get('displayStatus') || '';
    const tagFilter = searchParams.get('tag') || '';
    const relTypeFilter = searchParams.get('relType') || '';
    const typeGroupFilter = searchParams.get('typeGroup') || '';
    const contactLevelFilter = searchParams.get('contactLevel') || '';
    const strengthFilter = searchParams.get('strength') || '';
    const focusFilter = searchParams.get('focus') || '';
    const keyOnly = searchParams.get('keyContacts') === '1';
    const overdueOnly = searchParams.get('overdue') === '1';
    const { page, pageSize } = readPaging(searchParams);

    let data = filterByMockRole(listMockRecords().filter(r => !r.isDeleted), mockRole);

    if (keyword) {
      data = data.filter(r => {
        const fields = [
          r.orgName, r.contactName, r.city, r.maintainer,
          r.department, r.contactTitle, r.contactInfo,
          r.remark, r.latestInteractionRecord,
          r.stakeholderType, r.targetCategoryList, r.region,
          r.filler, r.maintainerOrg, r.adminLevel, r.titleLevel,
        ];
        const tagNames = (r.tags || []).map((t: any) => typeof t === 'string' ? t : t?.name || '').join(' ');
        return fields.some(f => (f || '').toLowerCase().includes(keyword)) || tagNames.toLowerCase().includes(keyword);
      });
    }
    if (region)     data = data.filter(r => r.region === region);
    if (stakeholderType) data = data.filter(r => r.stakeholderType === stakeholderType);
    if (adminLevel) data = data.filter(r => r.adminLevel === adminLevel);
    if (targetCategoryList) data = data.filter(r => toSegment(r.targetCategoryList) === targetCategoryList);
    if (segmentGroup) data = data.filter(r => SEGMENT_GROUPS[segmentGroupOf(r.targetCategoryList)].label === segmentGroup);
    if (city) data = data.filter(r => r.city === city);
    if (ownerOrgName) data = data.filter(r => r.localOffice === ownerOrgName);
    if (titleLevel) {
      const bucket = { Senior: 'senior', 'Mid-level': 'mid', Junior: 'junior' }[titleLevel];
      data = data.filter(r => getDecisionBucket(r) === bucket);
    }
    if (priority)   data = data.filter(r => r.priority === priority);
    if (tagFilter)  data = data.filter(r => (r.tags || []).includes(tagFilter));
    // strength and type take one short name or several, comma-separated (the dashboard links "Met,None")
    const strengthValues = strengthFilter
      ? RELATIONSHIP_STRENGTHS.filter((s) => strengthFilter.split(',').includes(s.short)).map((s) => s.value)
      : [];
    const relTypeValues = relTypeFilter ? relTypeFilter.split(',') : [];
    const matchesRelationship = (r: (typeof data)[number], ignoreStrength = false) => {
      const f = relationshipFields(r);
      if (relTypeValues.length && !relTypeValues.includes(f.relType)) return false;
      if (typeGroupFilter && TYPE_GROUPS[f.typeGroup].label !== typeGroupFilter) return false;
      if (contactLevelFilter && !contactLevelFilter.split(',').includes(f.contactLevel)) return false;
      if (!ignoreStrength && strengthValues.length && !strengthValues.includes(f.strength)) return false;
      if (focusFilter && !focusFilter.split(',').some((x) => f.focusAreas.includes(x))) return false;
      if (keyOnly && !f.keyContact) return false;
      if (overdueOnly && !f.overdue) return false;
      return true;
    };
    // Counts for the strength strip ignore the strength filter itself, so the strip keeps showing every level
    const strengthCounts = [0, 0, 0, 0, 0];
    for (const r of data) if (matchesRelationship(r, true)) strengthCounts[relationshipFields(r).strength] += 1;
    data = data.filter((r) => matchesRelationship(r));
    if (displayStatus === 'Maintained' || displayStatus === 'Not Maintained') {
      data = data.filter((r) => {
        const maintained = listMockInteractions(r.id).some(isInteractionInCurrentQuarter);
        return displayStatus === 'Maintained' ? maintained : !maintained;
      });
    }

    const all = listMockRecords();
    let decorated = data.map((r) => withRelationshipFields(decorateMockRecord(r, all, listMockInteractions(r.id).map((i) => i.date))));
    if (displayStatus === 'Needs Attention') {
      decorated = decorated.filter((r) => r.relationDisplay.baseStatus !== 'NORMAL');
    } else if (displayStatus && displayStatus !== 'Maintained' && displayStatus !== 'Not Maintained') {
      decorated = decorated.filter((r) => r.displayStatus === displayStatus);
    }

    const sortValue = (r: (typeof decorated)[number]) => {
      if (sortField === 'targetCategoryName') return toSegment(r.targetCategoryList);
      if (sortField === 'ownerOrg') return r.localOffice;
      if (sortField === 'priority') return String(PRIORITY_OPTIONS.indexOf(r.priority));
      if (sortField === 'relType') return r.relType;
      if (sortField === 'contactLevel') return String(CONTACT_LEVELS.findIndex((l) => l.short === r.contactLevel));
      if (sortField === 'strength') return String(r.strength);
      return (r as unknown as Record<string, unknown>)[sortField] ?? '';
    };
    decorated.sort((a, b) => sortDirection * String(sortValue(a)).localeCompare(String(sortValue(b)), 'en', { numeric: true }));

    const total = decorated.length;
    const paginated = decorated.slice((page - 1) * pageSize, page * pageSize);
    return NextResponse.json({ data: paginated, total, page, pageSize, totalPages: Math.ceil(total / pageSize), strengthCounts });
  }
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const { page, pageSize } = readPaging(searchParams);
    const skip = (page - 1) * pageSize;
    const keyword = searchParams.get('keyword') || '';

    const region = searchParams.get('region') || '';
    const stakeholderType = searchParams.get('stakeholderType') || '';
    const adminLevel = searchParams.get('adminLevel') || '';
    const targetCategoryList = searchParams.get('targetCategoryList') || '';
    const city = searchParams.get('city') || '';
    const titleLevel = searchParams.get('titleLevel') || '';
    const priority = searchParams.get('priority') || '';
    const updatedStatus = searchParams.get('updatedStatus') || '';
    const displayStatus = searchParams.get('displayStatus') || '';
    const tagFilter = searchParams.get('tag') || '';
    const ownerOrgNameFilter = searchParams.get('ownerOrgName') || '';
    // INITIAL_IMPORT_TOOL_START
    // After an initial import, filter by batch for manual review and to classify only that batch.
    const importBatchId = searchParams.get('importBatchId') || '';
    // INITIAL_IMPORT_TOOL_END

    // Sort field allowlist: invalid fields/directions fall back to updatedAt desc
    const SORTABLE_FIELDS = new Set([
      'updatedAt', 'lastConfirmedAt', 'stakeholderType',
      'adminLevel', 'titleLevel', 'city', 'region',
      'targetCategoryName', 'displayStatus', 'ownerOrg', 'maintainer', 'filler',
      'contactName', 'orgName', 'priority', 'latestInteractionDate', 'totalInteractions',
      // Relationship model fields: computed per record, sorted in memory below
      'relType', 'contactLevel', 'strength',
    ]);
    let sortField = searchParams.get('sortField') || 'updatedAt';
    let sortOrder: 'asc' | 'desc' = (searchParams.get('sortOrder') as 'asc' | 'desc') || 'desc';
    if (!SORTABLE_FIELDS.has(sortField)) { sortField = 'updatedAt'; sortOrder = 'desc'; }
    if (sortOrder !== 'asc' && sortOrder !== 'desc') { sortOrder = 'desc'; }

    // Permission filter
    // scope=hq: personal view of HQ relationships (region = HQ and the user is owner/filler).
    // This scope stands alone; it does not combine with the normal region scope and never widens any permission.
    const isHqScope = searchParams.get('scope') === 'hq';
    const permFilter = isHqScope
      ? buildHqPersonalFilter(user)
      : await buildPermissionFilter(user);

    const where: any = { ...permFilter, isDeleted: false };

    if (keyword) {
      const keywordOrConditions: any[] = [
        { orgName: { contains: keyword } },
        { contactName: { contains: keyword } },
        { city: { contains: keyword } },
        { department: { contains: keyword } },
        { contactTitle: { contains: keyword } },
        { contactInfo: { contains: keyword } },
        { remark: { contains: keyword } },
        { latestInteractionRecord: { contains: keyword } },
        { stakeholderType: { contains: keyword } },
        { targetCategory: { name: { contains: keyword } } },
        { region: { contains: keyword } },
        { maintainerOrg: { contains: keyword } },
        { maintainerDerivedRegionName: { contains: keyword } },
        { maintainerMilitaryBranchName: { contains: keyword } },
        { maintainerSecondaryOrgName: { contains: keyword } },
        { adminLevel: { contains: keyword } },
        { titleLevel: { contains: keyword } },
        { relationTags: { some: { tag: { name: { contains: keyword } } } } },
      ];

      const matchedUsers = await prisma.user.findMany({
        where: { displayName: { contains: keyword } },
        select: { id: true },
        take: 50,
      });
      if (matchedUsers.length) {
        for (const u of matchedUsers) {
          keywordOrConditions.push({ maintainer: { contains: u.id } });
          keywordOrConditions.push({ filler: { contains: u.id } });
        }
      }

      where.OR = keywordOrConditions;
    }

    // must be intersected (AND) with the permission filter. Assigning where.region directly would overwrite the
    // region condition in permFilter, and a region account could read others' data just by passing ?region= ?region=<another region> .
    if (region) where.AND = [...(where.AND || []), { region: { in: getRegionNameVariants(region) } }];
    if (stakeholderType) where.stakeholderType = stakeholderType;
    if (adminLevel) where.adminLevel = adminLevel;
    const segmentGroup = searchParams.get('segmentGroup') || '';
    if (targetCategoryList) {
      where.targetCategory = targetCategoryList === 'Other'
        ? { is: { name: { contains: 'Other' } } }
        : { is: { name: { in: storedNamesFor(targetCategoryList) } } };
    } else if (segmentGroup) {
      const names = SEGMENTS.filter((seg) => SEGMENT_GROUPS[seg.group].label === segmentGroup).flatMap((seg) => storedNamesFor(seg.name));
      where.targetCategory = names.length ? { is: { name: { in: names } } } : { is: { name: { contains: 'Other' } } };
    }
    if (titleLevel) where.titleLevel = titleLevel;
    if (priority) where.priority = priority;
    // Filter by org name: same-name orgs across regions match together (same dedupe logic as the dropdown)
    if (ownerOrgNameFilter) {
      where.ownerOrg = { is: { orgName: ownerOrgNameFilter } };
    }
    // INITIAL_IMPORT_TOOL_START
    // Only applies when the user is looking at a specific initial import batch; does not affect the normal list.
    if (importBatchId) where.importBatchId = importBatchId;
    // INITIAL_IMPORT_TOOL_END

    // HQ relationships take part in no issue checks: they are never Incomplete Info, and are not excluded by "required field empty" from
    // the Updated / Not Updated / Maintained / Not Maintained filters (otherwise they would not show under any status filter).
    const nonHqScope = { region: { notIn: getRegionNameVariants(HQ_REGION) } };

    // ── Status filters: share the same rules as the badges ────────────────────────────────────────
    //
    // "Incomplete Info" is computed entirely in SQL (required field empty / duplicate) and does not read the relationStatus column;
    // that column can hold stale values, which would make a fixed record still filter as an issue.
    // "Owner Inactive" cannot join the User table in SQL to check departures, so it still relies on the relationStatus column;
    // that column is maintained by the write paths and the daily MDM sync, consistent with the badges.
    //
    // The field set must match REQUIRED_FIELDS_FOR_INFO_CHECK in relationStatus.ts.
    const blankOrSlashConditions = ['city', 'orgName', 'contactTitle', 'contactName', 'contactInfo', 'maintainer']
      .flatMap((f) => [{ [f]: '', ...nonHqScope }, { [f]: '/', ...nonHqScope }]);
    const employeeAnomalyConditions = [
      { relationStatus: { in: ['EMPLOYEE_ANOMALY', 'Owner Inactive', 'Owner Inactive'] }, ...nonHqScope },
    ];

    // Filters where "duplicate" matters: the four normal states exclude duplicates, the two issue states match them.
    // Use the list of duplicate record ids instead of building OR/NOT over 5 fields: with many duplicate groups the latter
    // expands to N×5 comparisons and drags the query down. One self-join gets the ids; then only in / notIn is used.
    const DUP_AWARE_STATUSES = new Set(['Updated', 'Not Updated', 'Maintained', 'Not Maintained', 'Incomplete Info', 'Duplicate', 'Needs Attention']);
    let duplicateIds: number[] = [];
    if (DUP_AWARE_STATUSES.has(displayStatus)) {
      const rows = await prisma.$queryRaw<Array<{ id: number }>>`
        SELECT t.id FROM prm_records t
        WHERE t.isDeleted = 0
          AND t.region NOT IN (${Prisma.join(getRegionNameVariants(HQ_REGION))})
          AND EXISTS (
            SELECT 1 FROM prm_records d
            WHERE d.isDeleted = 0
              AND d.id <> t.id
              AND d.region = t.region
              AND d.orgName = t.orgName
              AND d.department = t.department
              AND d.contactTitle = t.contactTitle
              AND d.contactName = t.contactName
          )
      `;
      duplicateIds = rows.map((row) => Number(row.id));
    }
    const dupIdCondition = duplicateIds.length ? [{ id: { in: duplicateIds } }] : [];

    const quarterRange = getLocalQuarterRange(nowLocal());
    const quarterStartText = toDateOnlyText(quarterRange.start);
    const quarterEndText = toDateOnlyText(quarterRange.end);
    const maintainedThisQuarterCondition = {
      isDeleted: false,
      OR: [
        { dateDt: { gte: quarterRange.start, lt: quarterRange.end } },
        { date: { gte: quarterStartText, lt: quarterEndText } },
      ],
    };

    // Normal = neither Incomplete Info (required fields present + no duplicate) nor Owner Inactive
    const notAnomalyConditions = [
      ...blankOrSlashConditions,
      ...dupIdCondition,
      ...employeeAnomalyConditions,
    ];

    if (displayStatus === 'Updated') {
      where.lastConfirmedAt = { gte: getCurrentQuarterStart() };
      where.NOT = [...((where.NOT as any[]) || []), ...notAnomalyConditions];
    } else if (displayStatus === 'Not Updated') {
      // lastConfirmedAt is non-null (@default(now())), so lt alone decides Not Updated
      where.AND = [...(where.AND || []), { lastConfirmedAt: { lt: getCurrentQuarterStart() } }];
      where.NOT = [...((where.NOT as any[]) || []), ...notAnomalyConditions];
    } else if (displayStatus === 'Maintained') {
      where.interactions = { some: maintainedThisQuarterCondition };
      where.NOT = [...((where.NOT as any[]) || []), ...notAnomalyConditions];
    } else if (displayStatus === 'Not Maintained') {
      where.NOT = [
        ...((where.NOT as any[]) || []),
        ...notAnomalyConditions,
        { interactions: { some: maintainedThisQuarterCondition } },
      ];
    } else if (displayStatus === 'Owner Inactive' || displayStatus === 'Owner Inactive') {
      where.AND = [...(where.AND || []), nonHqScope, { OR: employeeAnomalyConditions }];
    } else if (displayStatus === 'Needs Attention') {
      // Anything carrying a warning flag in the list: data issues, duplicates or an inactive owner
      where.AND = [...(where.AND || []), nonHqScope, { OR: [...blankOrSlashConditions, ...dupIdCondition, ...employeeAnomalyConditions] }];
    } else if (displayStatus === 'Incomplete Info') {
      where.AND = [...(where.AND || []), nonHqScope, {
        OR: [...blankOrSlashConditions, ...dupIdCondition],
      }];
    } else if (displayStatus === 'Missing Info') {
      where.AND = [...(where.AND || []), nonHqScope, { OR: blankOrSlashConditions }];
    } else if (displayStatus === 'Duplicate') {
      // With no duplicates, use a condition that is always false so Prisma does not treat OR: [] as unconditional
      where.AND = [...(where.AND || []), nonHqScope, { OR: dupIdCondition.length ? dupIdCondition : [{ id: -1 }] }];
    } else if (displayStatus === 'Unclassified') {
      where.AND = [...(where.AND || []), unclassifiedWhere()];
    } else if (displayStatus === 'Insufficient Info') {
      where.AND = [...(where.AND || []), insufficientInfoWhere()];
    } else if (updatedStatus === 'outdated') {
      where.lastConfirmedAt = { lt: getCurrentQuarterStart() };
    } else if (updatedStatus === 'ok') {
      where.lastConfirmedAt = { gte: getCurrentQuarterStart() };
    }

    // Tag filter: look up IDs first, then filter by tagId to use the FK index; return empty early if nothing matches
    if (tagFilter) {
      const tag = await prisma.tag.findUnique({ where: { name: tagFilter } });
      if (!tag) return NextResponse.json({ data: [], total: 0, page, pageSize, totalPages: 0, strengthCounts: [0, 0, 0, 0, 0] });
      where.relationTags = { some: { tagId: tag.id } };
    }

    // ── Relationship model filters (Type / Level / Strength / Focus / Key contacts / Overdue) ──────────
    // These values are stored or derived per record (src/lib/relationshipView.ts), so they are matched in
    // memory over a light projection of every row the filters above allow, the same way the demo path does.
    const relTypeFilter = searchParams.get('relType') || '';
    const typeGroupFilter = searchParams.get('typeGroup') || '';
    const contactLevelFilter = searchParams.get('contactLevel') || '';
    const strengthFilter = searchParams.get('strength') || '';
    const focusFilter = searchParams.get('focus') || '';
    const keyOnly = searchParams.get('keyContacts') === '1';
    const overdueOnly = searchParams.get('overdue') === '1';
    const strengthValues = strengthFilter
      ? RELATIONSHIP_STRENGTHS.filter((st) => strengthFilter.split(',').includes(st.short)).map((st) => st.value)
      : [];
    const relTypeValues = relTypeFilter ? relTypeFilter.split(',') : [];
    const relationshipSort = sortField === 'relType' || sortField === 'contactLevel' || sortField === 'strength';
    const hasRelationshipFilter = Boolean(relTypeValues.length || typeGroupFilter || contactLevelFilter || strengthValues.length || focusFilter || keyOnly || overdueOnly);

    const lightRows = await prisma.prmRecord.findMany({
      where,
      select: {
        id: true, relType: true, contactLevel: true, stance: true, focusAreas: true, connections: true,
        stakeholderType: true, adminLevel: true, titleLevel: true, contactTitle: true, orgName: true, region: true,
        maintainer: true, totalInteractions: true, latestInteractionDate: true,
        targetCategory: { select: { name: true } }, ownerOrg: { select: { orgName: true } },
      },
    });
    const lightFields = new Map(lightRows.map((row) => [row.id, relationshipFields(relationshipSourceFromRow({
      ...row, targetCategoryList: row.targetCategory?.name || '', ownerOrgName: row.ownerOrg?.orgName || '',
    }))]));
    const matchesRelationship = (id: number, ignoreStrength = false) => {
      const f = lightFields.get(id);
      if (!f) return false;
      if (relTypeValues.length && !relTypeValues.includes(f.relType)) return false;
      if (typeGroupFilter && TYPE_GROUPS[f.typeGroup].label !== typeGroupFilter) return false;
      if (contactLevelFilter && !contactLevelFilter.split(',').includes(f.contactLevel)) return false;
      if (!ignoreStrength && strengthValues.length && !strengthValues.includes(f.strength)) return false;
      if (focusFilter && !focusFilter.split(',').some((x) => f.focusAreas.includes(x))) return false;
      if (keyOnly && !f.keyContact) return false;
      if (overdueOnly && !f.overdue) return false;
      return true;
    };
    // Counts for the strength strip ignore the strength filter itself, so the strip keeps showing every level
    const strengthCounts = [0, 0, 0, 0, 0];
    for (const row of lightRows) if (matchesRelationship(row.id, true)) strengthCounts[lightFields.get(row.id)!.strength] += 1;

    let pageIds: number[] | null = null;
    let total: number;
    if (hasRelationshipFilter || relationshipSort) {
      const ids = lightRows.map((row) => row.id).filter((id) => matchesRelationship(id));
      if (relationshipSort) {
        const dir = sortOrder === 'asc' ? 1 : -1;
        const key = (id: number) => {
          const f = lightFields.get(id)!;
          if (sortField === 'relType') return f.relType;
          if (sortField === 'contactLevel') return String(CONTACT_LEVELS.findIndex((l) => l.short === f.contactLevel));
          return String(f.strength);
        };
        ids.sort((a, b) => dir * key(a).localeCompare(key(b), 'en', { numeric: true }) || a - b);
      }
      total = ids.length;
      pageIds = ids.slice(skip, skip + pageSize);
    } else {
      total = lightRows.length;
    }

    const records = await prisma.prmRecord.findMany({
      where: pageIds ? { id: { in: pageIds } } : where,
      ...(pageIds ? {} : { skip, take: pageSize }),
      orderBy: (() => {
        const tail = [{ orgName: 'asc' as const }, { contactName: 'asc' as const }, { id: 'asc' as const }];
        if (sortField === 'targetCategoryName') return [{ targetCategory: { name: sortOrder } }, ...tail];
        if (sortField === 'displayStatus') return [{ relationStatus: sortOrder }, { lastConfirmedAt: sortOrder }, ...tail];
        if (sortField === 'ownerOrg') return [{ ownerOrg: { orgName: sortOrder } }, ...tail];
        if (relationshipSort) return tail;
        return [{ [sortField]: sortOrder }, ...tail];
      })(),
      include: {
        relationTags: { include: { tag: { select: { name: true } } } },
        targetCategory: { select: { id: true, name: true } },
        ownerOrg: { select: { id: true, orgName: true } },
      },
    });

    // Resolve all people UIDs → names in bulk (owner / maintainer / filler all via the User table)
    const allUids = new Set<string>();
    for (const r of records) {
      for (const uidStr of [r.maintainer, r.filler]) {
        if (!uidStr) continue;
        uidStr.trim().split(',').forEach((s) => s.trim() && allUids.add(s.trim()));
      }
    }
    const uidUsers = allUids.size
      ? await prisma.user.findMany({ where: { id: { in: Array.from(allUids) } }, select: { id: true, displayName: true, employeeStatusName: true } })
      : [];
    const uidMap = new Map(uidUsers.map((u) => [u.id, u.displayName]));

    // User Employee IDs missing from the User table → fill in from MDM, then back into uidMap
    const missingUids = Array.from(allUids).filter((uid) => !uidMap.has(uid));
    if (missingUids.length) {
      await ensureInactiveUsersFromRaw(prisma, missingUids.join(',')).catch(() => {});
      const newUsers = await prisma.user.findMany({
        where: { id: { in: missingUids } },
        select: { id: true, displayName: true, employeeStatusName: true },
      });
      for (const u of newUsers) {
        uidMap.set(u.id, u.displayName);
        uidUsers.push(u);
      }
    }

    // People status: uses the same @/lib/relationStatus rules as the write paths and nightly jobs,
    // instead of a separate departure word list here, so reads and writes always agree.
    const peopleStatus = await loadRelationPeopleStatus(prisma, Array.from(allUids));

    // uid → displayName: check the User table first, then the legacy name string stored in the DB, finally fall back to the UID
    const resolveUids = (uidStr: string, storedNames?: string | null) => {
      const uids = uidStr.split(',').map((s) => s.trim()).filter(Boolean);
      if (!uids.length) return '';
      const fallback = storedNames
        ? storedNames.split('/').map((s) => s.trim()).filter(Boolean)
        : [];
      return uids.map((uid, i) => uidMap.get(uid) || fallback[i] || uid).join(' / ');
    };

    // Bulk query records with interactions in the current quarter recordId
    const recordIds = records.map((r) => r.id);
    const visitedLogs = recordIds.length
      ? await prisma.interactionLog.findMany({
          where: {
            recordId: { in: recordIds },
            isDeleted: false,
          },
          select: {
            recordId: true,
            date: true,
            dateDt: true,
          },
        })
      : [];
    const visitedRecordIds = new Set(
      visitedLogs
        .filter((log) => {
          const interactionDate = parseLocalDate(log.dateDt || log.date);
          return !!interactionDate && interactionDate >= quarterRange.start && interactionDate < quarterRange.end;
        })
        .map((log) => log.recordId),
    );

    // Bulk duplicate detection: group by dedup key; groups with count > 1  are duplicates
    const dedupMap = new Map<string, { region: string; orgName: string; department: string; contactTitle: string; contactName: string }>();
    for (const r of records) {
      const key = buildDedupKey(r);
      if (!dedupMap.has(key)) dedupMap.set(key, { region: r.region, orgName: r.orgName, department: r.department, contactTitle: r.contactTitle, contactName: r.contactName });
    }
    const uniqueDedupKeys = Array.from(dedupMap.values());
    const dupGroups = uniqueDedupKeys.length
      ? await prisma.prmRecord.groupBy({
          by: ['region', 'orgName', 'department', 'contactTitle', 'contactName'],
          where: {
            isDeleted: false,
            OR: uniqueDedupKeys.map((k) => ({
              region: k.region, orgName: k.orgName, department: k.department,
              contactTitle: k.contactTitle, contactName: k.contactName,
            })),
          },
          _count: { _all: true },
        })
      : [];
    const dupKeySet = new Set(
      dupGroups
        .filter((g) => g._count._all > 1)
        .map((g) => buildDedupKey(g)),
    );

    // Format output
    // Badges are always computed live and share collectRelationIssues with the filter SQL and the write paths.
    // DB relationStatus in the DB is only an SQL pre-filter for "Owner Inactive" and is not used for display.
    const data = records.map((r) => {
      const isDuplicate = dupKeySet.has(buildDedupKey(r));
      const issues = collectRelationIssues(r, { isDuplicate, people: peopleStatus });
      const baseStatus = statusFromIssues(issues);
      const updated = isUpdatedThisQuarter(r.lastConfirmedAt);
      const visited = visitedRecordIds.has(r.id);
      const rd = {
        baseStatus,
        showDots: baseStatus === 'NORMAL',
        updateDoneThisQuarter: updated,
        visitDoneThisQuarter: visited,
        updateTooltip: (updated ? 'Updated this quarter' : 'Stale') as 'Updated this quarter' | 'Stale',
        visitTooltip: (visited ? 'Engaged this quarter' : 'No recent activity') as 'Engaged this quarter' | 'No recent activity',
      };
      const derivedDisplayStatus: string =
        baseStatus === 'INFO_ANOMALY' ? 'Incomplete Info'
        : baseStatus === 'EMPLOYEE_ANOMALY' ? 'Owner Inactive'
        : updated ? 'Updated' : 'Not Updated';
      return {
        ...r,
        tags: r.relationTags.map((rt) => rt.tag.name),
        relationTags: undefined,
        maintainerNames: resolveUids(r.maintainer),
        fillerNames: resolveUids(r.filler),
        targetCategoryList: displayTargetCategoryList(r),
        maintainerOrg: buildMaintainerOrgDisplayFromStoredFields(r),
        maintainerOrgName: r.maintainerOrg || '',
        ownerOrgName: r.ownerOrg?.orgName || '',
        displayStatus: derivedDisplayStatus,
        relationDisplay: rd,
        anomalyIssues: issues,
        anomalyReasons: issues.map((issue) => issue.detail),
        classifyStage: getClassifyStage(r),
        ...relationshipFields(relationshipSourceFromRow({ ...r, ownerOrgName: r.ownerOrg?.orgName || '', maintainerNames: resolveUids(r.maintainer) })),
      };
    });

    // The list only "displays": relationDisplay / displayStatus above are already live results.
    // It must not write them back to relationStatus: the live rules lack two checks the write side has
    // (reevaluateRelationStatus): "junk values" and "AI business issues", so a write-back would reset those issues to NORMAL.
    // relationStatus is owned by the write paths alone (create / edit / approve / import / classify / nightly sync); the list never writes.

    // In-memory sort: put the page back in the computed order
    if (pageIds) {
      const order = new Map(pageIds.map((id, index) => [id, index]));
      data.sort((a: any, b: any) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    }

    return NextResponse.json({ data, total, page, pageSize, totalPages: Math.ceil(total / pageSize), strengthCounts });
  } catch (error) {
    console.error('Failed to fetch list:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t fetch list', error) }, { status: 500 });
  }
}

// POST /api/records - create record
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
    const body = await request.json();
    return NextResponse.json(createMockRecord(body, mockRole), { status: 201 });
  }
  if (!USE_DB) return dbUnavailable();
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const body = await request.json();
    const tagIds: number[] = body.tagIds || [];

    // Region permission check
    if (isRegionRole(user.role)) {
      body.region = normalizeRegionName(user.effectiveRegion); // force the user's own region
    }
    // LOCAL: must have a local office, otherwise the record would fall outside their own scope
    if (user.role === 'LOCAL') {
      if (user.currentOrgId == null) {
        return NextResponse.json(
          { error: 'Your account has no office configured, so you cannot add relationships. Ask a region admin to set it in member management' },
          { status: 400 },
        );
      }
      // If the user's region is missing, fall back to the local office's region so no record is created with an empty region that nobody can approve
      const ownOrg = await prisma.orgDict.findFirst({
        where: { id: user.currentOrgId, isActive: true },
        select: { region: true },
      });
      body.region = normalizeRegionName(ownOrg?.region || user.effectiveRegion || '');
    }

    // Automatic fallback classification: fill empty classification fields; continue silently on failure
    const { meta: classifyMeta, patch: classifyPatch } = await tryAutoClassify(
      body,
      user.role,
      user.effectiveRegion || '',
    );
    if (classifyPatch.stakeholderType) body.stakeholderType = classifyPatch.stakeholderType;
    if (classifyPatch.targetCategoryList) body.targetCategoryList = classifyPatch.targetCategoryList;
    if (classifyPatch.adminLevel) body.adminLevel = classifyPatch.adminLevel;
    if (classifyPatch.titleLevel) body.titleLevel = classifyPatch.titleLevel;
    if (classifyPatch.region && !body.region) body.region = classifyPatch.region;

    // Resolve dictionary FK: targetCategoryList text → targetCategoryId
    if (body.targetCategoryList === INSUFFICIENT_INFO_LABEL) {
      body.targetCategoryList = '';
      body.targetCategoryId = null;
    }
    if (body.targetCategoryList && body.targetCategoryId == null) {
      const cat = await prisma.targetCategory.findFirst({
        where: { name: body.targetCategoryList, isActive: true },
        select: { id: true },
      });
      if (cat) body.targetCategoryId = cat.id;
    }
    const interactionDate = body.latestInteractionDate || '';
    const interactionDateDt = parseLocalDate(interactionDate);

    // If the client did not pick a filler, fall back to the signed-in user (with employee ID)
    const fillerFallback = JSON.stringify([{
      id: user.id, code: user.id, sapEmployeeNumber: '',
      adDomainAccount: user.username, name: user.displayName,
      companyEmail: '', organization: '', organizationName: '', company: '', companyName: '',
      positionName: '', dutyName: '',
      avatar: '', employeeStatusName: '', leaderName: '',
      mobilePhone: '', imUserId: '', isOrganLeader: false,
    }]);
    const [maintainerParsed, fillerParsed] = await Promise.all([
      parsePeopleField(prisma, body.maintainer),
      parsePeopleField(prisma, body.filler || fillerFallback),
    ]);

    const maintainerUids = maintainerParsed.uids.split(',').filter(Boolean);
    const fillerUids = fillerParsed.uids.split(',').filter(Boolean);

    try {
      await ensureInactiveUsersFromRaw(prisma, body.maintainer, body.filler || fillerFallback);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Couldn’t fill in owner/filler users';
      return NextResponse.json({ error: message }, { status: 400 });
    }

    const peopleValidation = await validatePeopleScope(prisma, user, maintainerUids, fillerUids, {
      maintainerRaw: body.maintainer,
      fillerRaw: body.filler || fillerFallback,
      recordRegion: body.region || '',
    });
    if (!peopleValidation.valid) {
      return NextResponse.json({ error: peopleValidation.errors.join('; ') }, { status: 400 });
    }

    const orgDerivation = await deriveRecordOrganizations(prisma, maintainerUids, undefined, {
      maintainerRaw: body.maintainer,
      fillerRaw: body.filler || fillerFallback,
      fillerUids,
      recordRegion: body.region || '',
    });

    // Duplicate detection + evaluate relationStatus
    const isDuplicate = await checkDuplicateRelation(prisma, {
      region: body.region || '',
      orgName: body.orgName || '',
      department: body.department || '',
      contactTitle: body.contactTitle || '',
      contactName: body.contactName || '',
    });
    const newRelationStatus = await reevaluateRelationStatus(prisma, {
      stakeholderType: body.stakeholderType || '',
      maintainer: maintainerParsed.uids,
      filler: fillerParsed.uids,
      region: body.region || '',
      city: body.city || '',
      orgName: body.orgName || '',
      department: body.department || '',
      contactTitle: body.contactTitle || '',
      contactName: body.contactName || '',
      contactInfo: body.contactInfo || '',
      priority: body.priority || '',
    }, { isDuplicate });

    // LOCAL users must use their own local office; REGION must stay within their region; HQ chooses freely
    let ownerOrgId: number | null = null;
    if (user.role === 'LOCAL') {
      ownerOrgId = user.currentOrgId ?? null;
    } else if (body.ownerOrgId != null) {
      if (isRegionRole(user.role)) {
        const org = await prisma.orgDict.findFirst({
          where: { id: body.ownerOrgId, isActive: true },
          select: { region: true },
        });
        if (!org || normalizeRegionName(org.region) !== normalizeRegionName(user.effectiveRegion)) {
          return NextResponse.json({ error: 'You can only choose offices in your region' }, { status: 403 });
        }
      }
      ownerOrgId = body.ownerOrgId;
    }

    const record = await prisma.prmRecord.create({
      data: {
        stakeholderType: body.stakeholderType || '',
        adminLevel: body.adminLevel || '',
        targetCategoryId: body.targetCategoryId ?? null,
        city: body.city || '',
        orgName: body.orgName || '',
        department: body.department || '',
        contactTitle: body.contactTitle || '',
        titleLevel: body.titleLevel || '',
        contactName: body.contactName || '',
        contactInfo: body.contactInfo || '',
        priority: body.priority || '',
        maintainer: maintainerParsed.uids,
        filler: fillerParsed.uids,
        maintainerOrg: orgDerivation.maintainerOrg,
        maintainerOrgId: null,
        ownerOrgId,
        region: body.region || '',
        remark: body.remark || '',
        latestInteractionDate: interactionDate,
        interactionDateDt,
        latestInteractionRecord: body.latestInteractionRecord || '',
        latestInteractionFeedback: body.latestInteractionFeedback || '',
        totalInteractions: (interactionDate && body.latestInteractionRecord) ? 1 : 0,
        lastConfirmedAt: nowLocal(),
        relationStatus: newRelationStatus,
        maintainerDerivedRegionCode: orgDerivation.maintainerDerivedRegionCode,
        maintainerDerivedRegionName: orgDerivation.maintainerDerivedRegionName,
        maintainerMilitaryBranchCode: orgDerivation.maintainerMilitaryBranchCode,
        maintainerMilitaryBranchName: orgDerivation.maintainerMilitaryBranchName,
        maintainerSecondaryOrgCode: orgDerivation.maintainerSecondaryOrgCode,
        maintainerSecondaryOrgName: orgDerivation.maintainerSecondaryOrgName,
        // Type / Level / stance / focus areas / the creator's own strength picked on the form
        ...relationshipColumnsFromInput(
          body,
          { region: body.region || '', ownerOrgName: '', maintainer: maintainerParsed.uids, maintainerNames: maintainerParsed.names, totalInteractions: 0 },
          user.displayName || user.username || '',
        ),
      },
    });

    // If there is a latest interaction, create the interaction record too
    if (body.latestInteractionDate && body.latestInteractionRecord) {
      const logDateDt = interactionDateDt;
      const log = await prisma.interactionLog.create({
        data: {
          recordId: record.id,
          date: body.latestInteractionDate,
          dateDt: logDateDt,
          type: body.latestInteractionType || 'Call',
          content: body.latestInteractionRecord,
          feedback: body.latestInteractionFeedback || '',
          createdBy: user.id,
        },
      });
      await prisma.interactionLogAudit.create({
        data: {
          interactionLogId: log.id,
          recordId: record.id,
          action: 'CREATE',
          changedBy: user.id,
          changes: JSON.stringify(buildInteractionCreateChanges({
            date: body.latestInteractionDate,
            type: body.latestInteractionType || 'Call',
            content: body.latestInteractionRecord,
            feedback: body.latestInteractionFeedback || '',
          })),
        },
      });
    }

    // Link tags
    if (tagIds.length > 0) {
      await prisma.relationTag.createMany({
        data: tagIds.map((tagId) => ({ recordId: record.id, tagId })),
      });
    }

    // When a new record forms a duplicate group, flag every record in the group as INFO_ANOMALY
    if (isDuplicate) {
      await propagateDuplicateGroupStatus(prisma, {
        region: body.region || '',
        orgName: body.orgName || '',
        department: body.department || '',
        contactTitle: body.contactTitle || '',
        contactName: body.contactName || '',
      });
    }

    return NextResponse.json({ ...record, _classify: classifyMeta }, { status: 201 });
  } catch (error) {
    console.error('Failed to create record:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t create record', error) }, { status: 500 });
  }
}
