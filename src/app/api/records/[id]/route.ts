import { relationshipColumnsFromInput, relationshipSourceFromRow } from '@/lib/relationshipPersist';
import { performance } from 'node:perf_hooks';
import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession, buildPermissionFilter, buildRecordAccessFilter, isOwnHqRecord } from '@/lib/auth';
import { USE_DB, dbUnavailable } from '@/lib/db';
import { MOCK_RECORDS } from '@/lib/mock/records';
import { deleteMockRecord, findMockRecord, listMockInteractions, listMockRecords, updateMockRecord } from '@/lib/mock/runtimeStore';
import { decorateMockRecord } from '@/lib/mock/recordDisplay';
import { relationshipFields, withRelationshipFields } from '@/lib/relationshipView';
import { classification } from '@/server/ai';
import { DEFAULT_TARGET_OPTIONS, INSUFFICIENT_INFO_LABEL } from '@/server/ai/classification/service';
import { parsePeopleField } from '@/lib/peopleFields';
import { validatePeopleScope, deriveRecordOrganizations } from '@/lib/orgDerivation';
import { nowLocal } from '@/lib/appTime';
import { buildAuditChanges } from '@/lib/auditChanges';
import { reevaluateRelationStatus, checkDuplicateRelation, propagateDuplicateGroupStatus, reevaluateFormerDuplicateGroup, buildDedupKey, collectRelationIssues, statusFromIssues, loadRelationPeopleStatus, parseUidList, normalizeDedupValue } from '@/lib/relationStatus';
import { getClassifyStage } from '@/lib/classifyStage';
import { isUpdatedThisQuarter } from '@/lib/quarterUtils';
import { ensureInactiveUsersFromRaw } from '@/lib/ensureInactiveUsers';
import { isRegionRole } from '@/lib/userRole';
import { normalizeRegionName, isHqRegion } from '@/lib/constants';

function displayTargetCategoryList(record: { stakeholderType?: string | null; targetCategory?: { name: string } | null }) {
  if (record.targetCategory?.name === INSUFFICIENT_INFO_LABEL) return '';
  if (record.targetCategory?.name) return record.targetCategory.name;
  return '';
}

async function attachInteractionCreatorNames<T extends { createdBy: string }>(interactions: T[]) {
  const createdByValues = Array.from(new Set(interactions.map((item) => item.createdBy).filter(Boolean)));
  if (createdByValues.length === 0) return interactions;

  const users = await prisma.user.findMany({
    where: { id: { in: createdByValues } },
    select: { id: true, displayName: true },
  });
  const nameById = new Map(users.map((user) => [user.id, user.displayName || user.id]));

  return interactions.map((item) => ({
    ...item,
    createdByName: nameById.get(item.createdBy) || item.createdBy,
  }));
}

// ── Permission helper: fetch the record first, then compare against the role's scope ──────────────────────────────────
async function fetchRecordWithAuth(
  id: number,
  user: Awaited<ReturnType<typeof getSession>>,
) {
  if (!user) return { error: 'Not signed in', status: 401, record: null };

  const record = await prisma.prmRecord.findUnique({
    where: { id },
    include: {
      interactions: {
        where: { isDeleted: false },
        orderBy: [{ dateDt: 'desc' }, { date: 'desc' }, { createdAt: 'desc' }],
      },
      relationTags: { include: { tag: { select: { id: true, name: true } } } },
      targetCategory: { select: { id: true, name: true } },
      ownerOrg: { select: { id: true, orgName: true } },
    },
  });

  if (!record) return { error: 'Record not found', status: 404, record: null };

  // Verify with a count using the permission filter: 0 means the current user cannot access this record
  const pf = await buildPermissionFilter(user);
  const accessible = await prisma.prmRecord.count({ where: { id, ...pf } });
  if (!accessible) {
    return { error: 'You do not have permission for this record', status: 403, record: null };
  }

  return { error: null, status: 200, record };
}

async function getClassificationTargetOptions() {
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

async function classifyRecordForOverwrite(existing: any, body: Record<string, any>, user: NonNullable<Awaited<ReturnType<typeof getSession>>>) {
  const startedAt = performance.now();
  try {
    const result = await classification.analyzeRecordClassification(
      {
        city: String(body.city || existing.city || ''),
        orgName: String(body.orgName || existing.orgName || ''),
        department: String(body.department || existing.department || ''),
        contactTitle: String(body.contactTitle || existing.contactTitle || ''),
        contactName: String(body.contactName || existing.contactName || ''),
        contactInfo: String(body.contactInfo || existing.contactInfo || ''),
        maintainerOrg: String(body.maintainerOrg || existing.maintainerOrg || ''),
        remark: String(body.remark || existing.remark || ''),
      },
      // Save/reclassify path: cap the AI timeout so a hung gateway degrades fast and does not block saving
      { role: user.role, userRegion: user.effectiveRegion || '', targetOptions: await getClassificationTargetOptions(), timeoutMs: 15_000 },
    );
    const elapsedMs = performance.now() - startedAt;
    const meta = {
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
    };

    if (result.meta.classificationStatus === 'TECH_FAILED') {
      return { updates: null, classifyResponse: result, classifyMeta: meta };
    }

    return {
      updates: {
        stakeholderType: result.data.stakeholderType,
        targetCategoryList: result.data.targetCategoryList,
        adminLevel: result.data.adminLevel,
        titleLevel: result.data.titleLevel,
        region: result.data.region,
      },
      classifyResponse: result,
      classifyMeta: meta,
    };
  } catch (error) {
    const elapsedMs = performance.now() - startedAt;
    return {
      updates: null,
      classifyResponse: null,
      classifyMeta: {
        triggered: true,
        error: error instanceof Error ? error.message : String(error),
        classificationStatus: 'TECH_FAILED',
        techFailedReason: error instanceof Error ? error.message : String(error),
        elapsedMs,
      },
    };
  }
}

// GET /api/records/[id] ─────────────────────────────────────────────────────
/** A positive integer id, or null for anything else (so a bad id is a 404, not a database error). */
function parseRecordId(raw: string): number | null {
  if (!/^\d{1,10}$/.test(raw)) return null;
  const id = Number(raw);
  return id > 0 && id <= 2_147_483_647 ? id : null;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    const id = parseRecordId((await params).id);
    if (id == null) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    const record = findMockRecord(id);
    if (!record) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    const interactions = listMockInteractions(id);
    const decorated = decorateMockRecord(record, listMockRecords(), interactions.map((i) => i.date));
    return NextResponse.json(withRelationshipFields({ ...decorated, interactions, tags: record.tags } as any));
  }
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const id = parseRecordId((await params).id);
    if (id == null) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    const record = await prisma.prmRecord.findUnique({
      where: { id },
      include: {
        interactions: {
          where: { isDeleted: false },
          orderBy: [{ dateDt: 'desc' }, { date: 'desc' }, { createdAt: 'desc' }],
        },
        relationTags: { include: { tag: { select: { id: true, name: true } } } },
        targetCategory: { select: { id: true, name: true } },
        ownerOrg: { select: { id: true, orgName: true } },
      },
    });

    if (!record) {
      return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    }

    // Non-HQ users cannot view soft-deleted records
    if (record.isDeleted && user.role !== 'HQ') {
      return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    }

    // Permission scope check (including HQ relationships the user maintains)
    const pf = await buildRecordAccessFilter(user);
    const accessible = await prisma.prmRecord.count({ where: { id: record.id, ...pf } });
    if (!accessible) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    const [maintainerResolved, fillerResolved] = await Promise.all([
      parsePeopleField(prisma, record.maintainer),
      parsePeopleField(prisma, record.filler),
    ]);

    // Details only read. relationStatus is owned by the write paths
    // (create / edit / approve / import / classify / nightly sync); viewing details never writes.
    //
    // The status and "why it is flagged" are still calculated and returned, so the client can show the
    // "Incomplete Info / Owner Inactive" reasons. This uses the same collectRelationIssues as the list.
    const [duplicateWith, people] = await Promise.all([
      prisma.prmRecord.findMany({
        where: {
          region: normalizeDedupValue(record.region),
          orgName: normalizeDedupValue(record.orgName),
          department: normalizeDedupValue(record.department),
          contactTitle: normalizeDedupValue(record.contactTitle),
          contactName: normalizeDedupValue(record.contactName),
          isDeleted: false,
          id: { not: record.id },
        },
        select: { id: true },
        take: 5,
      }),
      loadRelationPeopleStatus(prisma, [
        ...parseUidList(record.maintainer),
        ...parseUidList(record.filler),
      ]),
    ]);

    const issues = collectRelationIssues(record, {
      isDuplicate: duplicateWith.length > 0,
      duplicateWith: duplicateWith.map((item) => item.id),
      people,
    });
    const baseStatus = statusFromIssues(issues);
    const displayStatus =
      baseStatus === 'INFO_ANOMALY' ? 'Incomplete Info'
      : baseStatus === 'EMPLOYEE_ANOMALY' ? 'Owner Inactive'
      : isUpdatedThisQuarter(record.lastConfirmedAt) ? 'Updated' : 'Not Updated';

    return NextResponse.json({
      ...record,
      interactions: await attachInteractionCreatorNames(record.interactions),
      tags: record.relationTags.map((rt) => ({ id: rt.tag.id, name: rt.tag.name })),
      relationTags: undefined,
      maintainerNames: maintainerResolved.names || record.maintainer,
      fillerNames: fillerResolved.names || record.filler,
      targetCategoryList: displayTargetCategoryList(record),
      displayStatus,
      anomalyIssues: issues,
      anomalyReasons: issues.map((issue) => issue.detail),
      classifyStage: getClassifyStage(record),
      ...relationshipFields(relationshipSourceFromRow({ ...record, latestInteractionDate: record.latestInteractionDate, maintainerNames: maintainerResolved.names || record.maintainer, ownerOrgName: record.ownerOrg?.orgName, targetCategoryList: displayTargetCategoryList(record) } as any)),
    });
  } catch (error) {
    console.error('Failed to fetch record:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t fetch record', error) }, { status: 500 });
  }
}

// PUT /api/records/[id] ─────────────────────────────────────────────────────
// LOCAL cannot edit directly; must go through approval (UpdateRequest)
// REGION can only edit records in its own region
// HQ can edit everything
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    const id = parseRecordId((await params).id);
    if (id == null) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    const body = await request.json();
    if (body._action === 'confirm_update') {
      const updated = updateMockRecord(id, { lastConfirmedAt: nowLocal().toISOString() });
      if (!updated) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
      return NextResponse.json(updated);
    }
    if (body._action === 'reclassify') {
      const existing = findMockRecord(id);
      if (!existing) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
      const result = await classification.analyzeRecordClassification(
        {
          city: String(existing.city || ''),
          orgName: String(existing.orgName || ''),
          department: String(existing.department || ''),
          contactTitle: String(existing.contactTitle || ''),
          contactName: String(existing.contactName || ''),
          contactInfo: String(existing.contactInfo || ''),
          maintainerOrg: String(existing.maintainerOrg || ''),
          remark: String(existing.remark || ''),
        },
        { role: session?.role || 'HQ', userRegion: session?.region || '', targetOptions: [...DEFAULT_TARGET_OPTIONS] },
      );
      if (result.meta.classificationStatus === 'TECH_FAILED') {
        // A technical failure is a system-side issue: no write, no status change, not a data issue; return 503 ("retry later"),
        // not 500 (which would look like a crash). The record stays unclassified and the morning backfill job retries it.
        return NextResponse.json(
          { error: 'AI classification is temporarily unavailable; no classification results were changed. The daily backfill job will retry automatically.', detail: result.meta.techFailedReason },
          { status: 503 },
        );
      }
      const updated = updateMockRecord(id, result.data);
      return NextResponse.json({ ...updated, _classify: { triggered: true, ...result.meta } });
    }
    const updated = updateMockRecord(id, body, session?.displayName || session?.username);
    if (!updated) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    return NextResponse.json(withRelationshipFields(updated as any));
  }
  if (!USE_DB) return dbUnavailable();
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const body = await request.json();
    const id = parseRecordId((await params).id);
    if (id == null) return NextResponse.json({ error: 'Record not found' }, { status: 404 });

    const existing = await prisma.prmRecord.findUnique({ where: { id } });
    if (!existing || existing.isDeleted) {
      return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    }

    // Includes HQ relationships the user maintains (editable; deletion is still limited by the region check in DELETE below)
    const pf = await buildRecordAccessFilter(user);
    const accessible = await prisma.prmRecord.count({ where: { id: existing.id, ...pf } });
    if (!accessible) {
      return NextResponse.json({ error: 'You do not have permission for this record' }, { status: 403 });
    }

    // Confirm updated only (refresh lastConfirmedAt): any user with access can do this
    if (body._action === 'confirm_update') {
      const record = await prisma.prmRecord.update({
        where: { id },
        data: { lastConfirmedAt: nowLocal() },
      });
      return NextResponse.json(record);
    }

    // Manual AI classification refresh: any user who can access the record can do this; on confirmation only classification fields are overwritten.
    if (body._action === 'reclassify') {
      const { updates, classifyMeta } = await classifyRecordForOverwrite(existing, body, user);
      if (!updates) {
        // Same as above: if the AI gateway is down, change nothing and leave it to the daily backfill job
        return NextResponse.json(
          { error: 'AI classification is temporarily unavailable; no classification results were changed. The daily backfill job will retry automatically.', detail: classifyMeta.techFailedReason, _classify: classifyMeta },
          { status: 503 },
        );
      }

      let targetCategoryId: number | null = null;
      if (updates.targetCategoryList && updates.targetCategoryList !== INSUFFICIENT_INFO_LABEL) {
        const cat = await prisma.targetCategory.findFirst({
          where: { name: updates.targetCategoryList, isActive: true },
          select: { id: true },
        });
        targetCategoryId = cat?.id ?? null;
      }

      const mergedForDedup = {
        region: existing.region,
        orgName: existing.orgName,
        department: existing.department,
        contactTitle: existing.contactTitle,
        contactName: existing.contactName,
      };
      const isDuplicate = await checkDuplicateRelation(prisma, mergedForDedup, id);
      const newRelationStatus = await reevaluateRelationStatus(prisma, {
        stakeholderType: updates.stakeholderType,
        maintainer: existing.maintainer,
        filler: existing.filler,
        region: existing.region || '',
        city: existing.city,
        orgName: existing.orgName,
        department: existing.department,
        contactTitle: existing.contactTitle,
        contactName: existing.contactName,
        contactInfo: existing.contactInfo,
        priority: existing.priority,
      }, { isDuplicate });

      const record = await prisma.prmRecord.update({
        where: { id },
        data: {
          stakeholderType: updates.stakeholderType,
          targetCategoryId,
          adminLevel: updates.adminLevel,
          titleLevel: updates.titleLevel,
          region: user.role === 'HQ' ? updates.region : undefined,
          lastConfirmedAt: nowLocal(),
          relationStatus: newRelationStatus,
        },
      });
      return NextResponse.json({ ...record, targetCategoryList: updates.targetCategoryList === INSUFFICIENT_INFO_LABEL ? '' : updates.targetCategoryList, _classify: classifyMeta });
    }

    // HQ relationships the user maintains: HQ has no approving region, so they follow "whoever maintains it edits it", skipping the LOCAL write ban and the cross-region check.
    // The region field is still HQ-only (see the allowlist below), so this cannot move a relationship out of HQ.
    const ownHqRecord = isOwnHqRecord(user, existing);

    // LOCAL must never write to the main table directly
    if (user.role === 'LOCAL' && !ownHqRecord) {
      return NextResponse.json(
        { error: 'Local users cannot edit records directly. Please use "Request Change" to submit for approval' },
        { status: 403 },
      );
    }
    if (isRegionRole(user.role) && !ownHqRecord && normalizeRegionName(existing.region) !== normalizeRegionName(user.effectiveRegion)) {
      return NextResponse.json({ error: 'You do not have permission to edit records in other regions' }, { status: 403 });
    }

    // reclassify=true reclassify everything and overwrite the 5 classification fields
    let classifyMeta: Record<string, unknown> = { triggered: false };
    if (body.reclassify === true) {
      const result = await classifyRecordForOverwrite(existing, body, user);
      classifyMeta = result.classifyMeta;
      if (result.updates) {
        body.stakeholderType = result.updates.stakeholderType;
        body.targetCategoryList = result.updates.targetCategoryList;
        body.adminLevel = result.updates.adminLevel;
        body.titleLevel = result.updates.titleLevel;
        body.region = result.updates.region;
      }
    }

    // Resolve dictionary FKs: link automatically when the text value is present but no ID was given
    if (body.targetCategoryList === INSUFFICIENT_INFO_LABEL) {
      body.targetCategoryList = '';
      body.targetCategoryId = null;
    }
    if (body.targetCategoryList !== undefined && body.targetCategoryId === undefined) {
      const cat = body.targetCategoryList
        ? await prisma.targetCategory.findFirst({
            where: { name: body.targetCategoryList, isActive: true },
            select: { id: true },
          })
        : null;
      body.targetCategoryId = cat?.id ?? null;
    }
    // Handle tags
    const tagIds: number[] | undefined = body.tagIds;
    if (tagIds !== undefined) {
      await prisma.relationTag.deleteMany({ where: { recordId: id } });
      if (tagIds.length > 0) {
        await prisma.relationTag.createMany({
          data: tagIds.map((tagId) => ({ recordId: id, tagId })),
        });
      }
    }

    // Work out which fields actually changed, for the audit trail
    const AUDITABLE_FIELDS = [
      'stakeholderType', 'adminLevel', 'targetCategoryId', 'city', 'orgName',
      'department', 'contactTitle', 'titleLevel', 'contactName', 'contactInfo',
      'priority', 'maintainer', 'filler', 'remark',
      ...(user.role === 'HQ' ? ['region'] : []),
    ] as const;

    const filteredNewValues: Record<string, unknown> = {};
    for (const field of AUDITABLE_FIELDS) {
      if (body[field] !== undefined) {
        filteredNewValues[field] = body[field];
      }
    }

    // If maintainer/filler changed, parse JSON/UID → employee ID list + names
    const maintainerParsed = body.maintainer !== undefined
      ? await parsePeopleField(prisma, body.maintainer)
      : undefined;
    const fillerParsed = body.filler !== undefined
      ? await parsePeopleField(prisma, body.filler)
      : undefined;

    // filteredNewValues maintainer/filler in filteredNewValues must store the UID string, not the raw JSON body
    if (maintainerParsed !== undefined) filteredNewValues.maintainer = maintainerParsed.uids;
    if (fillerParsed !== undefined) filteredNewValues.filler = fillerParsed.uids;

    // Validate and re-derive whenever the owner or filler changes
    // Merge old record + patch → the final full list of people
    const finalMaintainerRaw = body.maintainer ?? existing.maintainer;
    const finalFillerRaw = body.filler ?? existing.filler;
    let orgDerivedData: Record<string, unknown> = {};
    if (body.maintainer !== undefined || body.filler !== undefined) {
      const mUids = (maintainerParsed?.uids || existing.maintainer).split(',').filter(Boolean);
      const fUids = (fillerParsed?.uids || existing.filler).split(',').filter(Boolean);
      const finalRecordRegion = user.role === 'HQ' ? (body.region ?? existing.region) : existing.region;

      try {
        await ensureInactiveUsersFromRaw(prisma, finalMaintainerRaw, finalFillerRaw);
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Couldn’t fill in owner/filler users';
        return NextResponse.json({ error: message }, { status: 400 });
      }

      const peopleValidation = await validatePeopleScope(prisma, user, mUids, fUids, {
        maintainerRaw: finalMaintainerRaw,
        fillerRaw: finalFillerRaw,
        recordRegion: finalRecordRegion,
      });
      if (!peopleValidation.valid) {
        return NextResponse.json({ error: peopleValidation.errors.join('; ') }, { status: 400 });
      }

      if (body.maintainer !== undefined || body.filler !== undefined) {
        const orgDerivation = await deriveRecordOrganizations(prisma, mUids, undefined, {
          maintainerRaw: finalMaintainerRaw,
          fillerRaw: finalFillerRaw,
          fillerUids: fUids,
          recordRegion: finalRecordRegion,
        });
        orgDerivedData = {
          maintainerOrg: orgDerivation.maintainerOrg,
          maintainerOrgId: null,
          maintainerDerivedRegionCode: orgDerivation.maintainerDerivedRegionCode,
          maintainerDerivedRegionName: orgDerivation.maintainerDerivedRegionName,
          maintainerMilitaryBranchCode: orgDerivation.maintainerMilitaryBranchCode,
          maintainerMilitaryBranchName: orgDerivation.maintainerMilitaryBranchName,
          maintainerSecondaryOrgCode: orgDerivation.maintainerSecondaryOrgCode,
          maintainerSecondaryOrgName: orgDerivation.maintainerSecondaryOrgName,
        };
      }
    }

    // Re-evaluate relationStatus (based on the merged record)
    const finalStakeholderType = body.stakeholderType ?? existing.stakeholderType;
    const finalMaintainer = maintainerParsed?.uids ?? existing.maintainer;
    const finalFiller = fillerParsed?.uids ?? existing.filler;
    const finalRegion = (user.role === 'HQ' ? (body.region ?? existing.region) : existing.region) || '';
    const mergedForDedup = {
      region: finalRegion,
      orgName: body.orgName ?? existing.orgName,
      department: body.department ?? existing.department,
      contactTitle: body.contactTitle ?? existing.contactTitle,
      contactName: body.contactName ?? existing.contactName,
    };
    const isDuplicate = await checkDuplicateRelation(prisma, mergedForDedup, id);
    const newRelationStatus = await reevaluateRelationStatus(prisma, {
      stakeholderType: finalStakeholderType,
      maintainer: finalMaintainer,
      filler: finalFiller,
      region: finalRegion,
      city: body.city ?? existing.city,
      orgName: body.orgName ?? existing.orgName,
      department: body.department ?? existing.department,
      contactTitle: body.contactTitle ?? existing.contactTitle,
      contactName: body.contactName ?? existing.contactName,
      contactInfo: body.contactInfo ?? existing.contactInfo,
      priority: body.priority ?? existing.priority,
    }, { isDuplicate });

    // Relationship owner org: HQ/REGION can change it; for REGION it must be in their region
    let newOwnerOrgId: number | null | undefined = undefined;
    if (user.role !== 'LOCAL' && body.ownerOrgId !== undefined) {
      if (isRegionRole(user.role) && body.ownerOrgId != null) {
        const org = await prisma.orgDict.findFirst({
          where: { id: body.ownerOrgId, isActive: true },
          select: { region: true },
        });
        if (!org || normalizeRegionName(org.region) !== normalizeRegionName(user.effectiveRegion)) {
          return NextResponse.json({ error: 'You can only choose offices in your region' }, { status: 403 });
        }
      }
      newOwnerOrgId = body.ownerOrgId ?? null;
    }

    // Relationship model fields (Type / Level / stance / focus areas / the editor's own strength / next step)
    const relationshipData = relationshipColumnsFromInput(
      body,
      { ...existing, maintainerNames: (await parsePeopleField(prisma, existing.maintainer)).names },
      user.displayName || user.username || '',
    );

    // Writable field allowlist (system fields cannot be written by business logic)
    const record = await prisma.prmRecord.update({
      where: { id },
      data: {
        stakeholderType:       body.stakeholderType       ?? undefined,
        adminLevel:       body.adminLevel        ?? undefined,
        targetCategoryId: body.targetCategoryId ?? undefined,
        city:             body.city              ?? undefined,
        orgName:          body.orgName           ?? undefined,
        department:       body.department        ?? undefined,
        contactTitle:     body.contactTitle      ?? undefined,
        titleLevel:       body.titleLevel        ?? undefined,
        contactName:      body.contactName       ?? undefined,
        contactInfo:      body.contactInfo       ?? undefined,
        priority:         body.priority          ?? undefined,
        maintainer:       maintainerParsed?.uids ?? undefined,
        filler:           fillerParsed?.uids     ?? undefined,
        // The region field is HQ-only
        region: user.role === 'HQ' ? (body.region ?? undefined) : undefined,
        ownerOrgId: newOwnerOrgId,
        remark:           body.remark            ?? undefined,
        lastConfirmedAt: nowLocal(),
        relationStatus: newRelationStatus,
        ...orgDerivedData,
        ...relationshipData,
      },
    });

    // dedup key changed: re-evaluate the old group (may no longer be duplicate) + the new group (may become duplicate)
    const oldDedupFields = {
      region: existing.region, orgName: existing.orgName,
      department: existing.department, contactTitle: existing.contactTitle,
      contactName: existing.contactName,
    };
    const dedupKeyChanged = buildDedupKey(oldDedupFields) !== buildDedupKey(mergedForDedup);
    if (dedupKeyChanged) {
      await reevaluateFormerDuplicateGroup(prisma, oldDedupFields, id);
    }
    if (isDuplicate) {
      await propagateDuplicateGroupStatus(prisma, mergedForDedup);
    }

    // ── Audit trail: create an approved record for direct edits by REGION / HQ ──────────
    const auditChanges = await buildAuditChanges(
      existing as Record<string, unknown>,
      filteredNewValues,
      prisma,
      {
        maintainerNames: maintainerParsed?.names,
        fillerNames: fillerParsed?.names,
      },
    );
    if (Object.keys(auditChanges).length > 0) {
      const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
      await prisma.updateRequest.create({
        data: {
          recordId: id,
          requestedByUserId: user.id,
          region: user.role === 'HQ' ? (existing.region || '') : (user.effectiveRegion || ''),
          localOffice: dbUser?.localOffice || '',
          changes: JSON.stringify(auditChanges),
          reason: 'Admin direct edit',
          status: 'approved',
          approvedByUserId: user.id,
          approvedAt: nowLocal(),
          decisionComment: `Edited directly by ${user.role === 'HQ' ? 'HQ' : 'region admin'} "${user.displayName}"; logged automatically`,
        },
      });
    }

    return NextResponse.json({ ...record, _classify: classifyMeta });
  } catch (error) {
    console.error('Failed to update record:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t update record', error) }, { status: 500 });
  }
}

// DELETE /api/records/[id] ──────────────────────────────────────────────────
// The business side always soft-deletes; physical deletes are forbidden
// LOCAL must go through the DeleteRequest approval flow
// REGION can soft-delete records in its own region directly
// HQ can soft-delete directly
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!USE_DB || session?.isMock) {
    if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    const id = parseRecordId((await params).id);
    if (id == null) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    const deleted = deleteMockRecord(id);
    if (!deleted) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    return NextResponse.json({ message: 'Deleted' });
  }
  if (!USE_DB) return dbUnavailable();
  try {
    const user = session;
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const id = parseRecordId((await params).id);
    if (id == null) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    const existing = await prisma.prmRecord.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    }
    if (existing.isDeleted) {
      return NextResponse.json({ error: 'Record already deleted' }, { status: 400 });
    }

    // HQ relationships have no approving region, so only HQ can delete them; give the reason explicitly instead of falling through to the misleading "no permission…" message below
    if (isHqRegion(existing.region) && user.role !== 'HQ') {
      return NextResponse.json(
        { error: 'HQ relationships cannot be deleted from the region or local side. If deletion is really needed, contact HQ' },
        { status: 403 },
      );
    }
    if (user.role === 'LOCAL') {
      return NextResponse.json(
        { error: 'Please use "Request Deletion" to submit for approval; deletion happens once the region approves' },
        { status: 403 },
      );
    }
    if (isRegionRole(user.role) && normalizeRegionName(existing.region) !== normalizeRegionName(user.effectiveRegion)) {
      return NextResponse.json({ error: 'You do not have permission to delete records in other regions' }, { status: 403 });
    }
    if (user.role !== 'HQ' && !isRegionRole(user.role)) {
      return NextResponse.json({ error: 'You do not have permission to delete records' }, { status: 403 });
    }

    // Soft delete directly; no physical delete
    await prisma.prmRecord.update({
      where: { id },
      data: {
        isDeleted: true,
        deletedAt: nowLocal(),
        deletedByUserId: user.id,
      },
    });

    // After deleting one record from a duplicate group, the remaining one may no longer be a duplicate and its "Incomplete Info" flag must be cleared.
    // Nothing else corrects it later, so recalculate explicitly here.
    await reevaluateFormerDuplicateGroup(prisma, {
      region: existing.region,
      orgName: existing.orgName,
      department: existing.department,
      contactTitle: existing.contactTitle,
      contactName: existing.contactName,
    }, id).catch((error) => {
      console.error('Failed to recalculate the duplicate group after deletion:', error);
    });

    // ── Audit trail: create an approved record for direct deletions by REGION / HQ ──────────
    const dbUserDel = await prisma.user.findUnique({ where: { id: user.id } });
    await prisma.deleteRequest.create({
      data: {
        recordId: id,
        requestedByUserId: user.id,
        region: user.role === 'HQ' ? (existing.region || '') : (user.effectiveRegion || ''),
        localOffice: dbUserDel?.localOffice || '',
        reason: 'Admin direct delete',
        status: 'approved',
        approvedByUserId: user.id,
        approvedAt: nowLocal(),
        decisionComment: `Deleted directly by ${user.role === 'HQ' ? 'HQ' : 'region admin'} "${user.displayName}"; logged automatically`,
      },
    });

    return NextResponse.json({ message: 'Deleted' });
  } catch (error) {
    console.error('Failed to delete record:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t delete record', error) }, { status: 500 });
  }
}
