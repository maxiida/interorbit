import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession, hashPassword } from '@/lib/auth';
import { MOCK_PEOPLE, findMockPerson, type MockPerson } from '@/lib/mock/people';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { ensureInactiveUsersFromRaw } from '@/lib/ensureInactiveUsers';
import {
  deriveOrganizationLabelFromEmployee,
  deriveRegionFromOrg,
  lookupEmployeesOrg,
} from '@/lib/orgDerivation';
import { nowLocal } from '@/lib/appTime';
import { reevaluateRelationStatus, checkDuplicateRelation } from '@/lib/relationStatus';
import { REGION_ROLE_VALUES, isRegionRole, normalizeRole } from '@/lib/userRole';
import { getRegionNameVariants, normalizeRegionName, HQ_REGION, isHqRegion } from '@/lib/constants';

/** HQ relationships are excluded from the members page "Unassigned Region" check */
const NON_HQ_SCOPE = { region: { notIn: getRegionNameVariants(HQ_REGION) } };

type EmployeeOrgPayload = Parameters<typeof deriveOrganizationLabelFromEmployee>[0];
const MAX_LOCAL_ACCOUNTS_PER_ORG = 3;

function buildEmployeeOrgResponse(emp: EmployeeOrgPayload, localOffice = '') {
  const orgResult = emp.exists ? deriveOrganizationLabelFromEmployee(emp) : null;

  return {
    organizationLabel: orgResult?.status === 'ok' ? orgResult.label : '',
    militaryBranchName: emp.militaryBranchName,
    militaryBranchCode: emp.militaryBranchCode,
    secondaryOrgName: emp.secondaryOrgName,
    secondaryOrgCode: emp.secondaryOrgCode,
    derivedRegionName: emp.derivedRegionName,
    derivedRegionCode: emp.derivedRegionCode,
    organizationName: emp.rawOrganizationName || emp.rawDepartmentName || emp.secondaryOrgName || localOffice || '',
    companyName: emp.rawCompanyName || emp.militaryBranchName || emp.secondaryOrgName || '',
    departmentName: emp.rawDepartmentName || '',
    employeeStatusName: emp.employeeStatusName || '',
  };
}

// Recalculate the status of every relationship where this user is owner/filler (called after an override change)
async function reevaluateUserRelationStatuses(userId: string): Promise<void> {
  const records = await prisma.$queryRaw<{ id: number }[]>`
    SELECT id FROM prm_records
    WHERE isDeleted = 0
      AND (FIND_IN_SET(${userId}, MaintainerID) > 0 OR FIND_IN_SET(${userId}, FillerID) > 0)
  `;
  if (!records.length) return;

  const ids = records.map((r) => Number(r.id));
  const fullRecords = await prisma.prmRecord.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, maintainer: true, filler: true, region: true, stakeholderType: true,
      relationStatus: true, city: true, orgName: true, department: true,
      contactTitle: true, contactName: true, contactInfo: true, priority: true,
    },
  });

  for (const rec of fullRecords) {
    const isDuplicate = await checkDuplicateRelation(prisma, {
      region: rec.region,
      orgName: rec.orgName,
      department: rec.department,
      contactTitle: rec.contactTitle,
      contactName: rec.contactName,
    }, rec.id);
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
    }, { isDuplicate });

    if (rec.relationStatus !== newStatus) {
      await prisma.prmRecord.update({ where: { id: rec.id }, data: { relationStatus: newStatus } });
    }
  }
}

// Demo mode directory: same shapes as the database responses below.
async function mockUsersResponse(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const session = await getSession();
  if (!session) return [];
  const toUser = (person: MockPerson, id: string = person.id) => ({
    ...person,
    id,
    username: person.email.split('@')[0],
    organization: person.localOffice || person.region || 'HQ',
    employeeCode: person.id,
    employeeStatusName: person.isActive ? 'Active' : 'Inactive',
    createdAt: '2025-09-01T08:00:00.000Z',
    updatedAt: '2025-09-01T08:00:00.000Z',
    employeeOrg: { organizationName: person.localOffice || person.region || 'HQ', companyName: 'Interorbit', militaryBranchName: 'Public Affairs' },
  });

  const keys = (sp.get('ids') || sp.get('id') || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (keys.length) {
    return keys.flatMap((key) => {
      const person = findMockPerson(key);
      return person ? [toUser(person, key)] : [];
    });
  }

  const region = session.role === 'HQ' ? sp.get('region') || '' : session.effectiveRegion;
  const role = sp.get('role') || '';
  // Only people with a sign-in account; the Directory tab reads the full staff list itself.
  return MOCK_PEOPLE
    .filter((p) => p.hasAccount)
    .filter((p) => !region || p.region === region)
    .filter((p) => !role || p.role === role)
    .filter((p) => sp.get('includeInactive') === '1' || p.isActive)
    .map((p) => toUser(p));
}

// GET /api/users
// Returns selectable users (for choosing fromUser / toUser in a transfer request)
// HQ: all users (optional ?region=xxx filter, optional ?role=REGION filter)
// REGION: users in the same region only
// LOCAL: users in the same region only (for choosing the recipient of a transfer request)
export async function GET(request: NextRequest) {
  if (!USE_DB) return NextResponse.json(await mockUsersResponse(request));
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

    const sp = request.nextUrl.searchParams;

    // Bulk user lookup (for the EmployeeTagList list view; several employee IDs at once)
    const idsParam = sp.get('ids') || '';
    if (idsParam) {
      const ids = idsParam.split(',').map(s => s.trim()).filter(Boolean);
      if (!ids.length) return NextResponse.json([]);

      const userSelect = {
        id: true, username: true, displayName: true, role: true, region: true,
        localOffice: true, organization: true, company: true, isActive: true, email: true, currentOrgId: true,
        sapEmployeeNumber: true, adDomainAccount: true, positionName: true,
        dutyName: true, avatar: true, employeeStatusName: true,
        leaderName: true, mobilePhone: true, imUserId: true, isOrganLeader: true,
        mdmSyncedAt: true,
      } as const;

      let found = await prisma.user.findMany({ where: { id: { in: ids } }, select: userSelect });

      // User IDs missing from the User table → fill in from MDM
      const foundIds = new Set(found.map(u => u.id));
      const missingIds = ids.filter(id => !foundIds.has(id));
      if (missingIds.length) {
        await ensureInactiveUsersFromRaw(prisma, missingIds.join(',')).catch(() => {});
        const extra = await prisma.user.findMany({ where: { id: { in: missingIds } }, select: userSelect });
        found = [...found, ...extra];
      }

      const empMap = await lookupEmployeesOrg(prisma, found.map(u => u.id), { skipMdmApi: true });
      const result = found.map(u => {
        const emp = empMap.get(u.id);
        return {
          ...u,
          role: normalizeRole(u.role),
          region: normalizeRegionName(u.region),
          employeeOrg: emp ? buildEmployeeOrgResponse(emp, u.localOffice) : null,
        };
      });

      return NextResponse.json(result);
    }

    // Exact lookup of one user (for EmployeeTagList display; no region filter)
    const idParam = sp.get('id') || '';
    if (idParam) {
      const found = await prisma.user.findUnique({
        where: { id: idParam },
        select: {
          id: true, username: true, displayName: true, role: true, region: true,
          localOffice: true, organization: true, company: true, isActive: true, email: true, currentOrgId: true,
          sapEmployeeNumber: true, adDomainAccount: true, positionName: true,
          dutyName: true, avatar: true, employeeStatusName: true,
          leaderName: true, mobilePhone: true, imUserId: true, isOrganLeader: true,
          mdmSyncedAt: true,
        },
      });
      if (!found) {
        // Employee ID not in the User table → fetch full info from MDM, write it, then query again
        await ensureInactiveUsersFromRaw(prisma, idParam).catch(() => {});
        const refetched = await prisma.user.findUnique({
          where: { id: idParam },
          select: {
            id: true, username: true, displayName: true, role: true, region: true,
            localOffice: true, organization: true, company: true, isActive: true, email: true, currentOrgId: true,
            sapEmployeeNumber: true, adDomainAccount: true, positionName: true,
            dutyName: true, avatar: true, employeeStatusName: true,
            leaderName: true, mobilePhone: true, imUserId: true, isOrganLeader: true,
            mdmSyncedAt: true,
          },
        });
        if (!refetched) return NextResponse.json([]);
        const empMap2 = await lookupEmployeesOrg(prisma, [refetched.id], { skipMdmApi: false });
        const emp2 = empMap2.get(refetched.id);
        return NextResponse.json([{
          ...refetched,
          role: normalizeRole(refetched.role),
          region: normalizeRegionName(refetched.region),
          employeeOrg: emp2 ? buildEmployeeOrgResponse(emp2, refetched.localOffice) : null,
        }]);
      }

      // Enrich with human-readable org/company names from mdm_organizations table
      const empMap = await lookupEmployeesOrg(prisma, [found.id], { skipMdmApi: false });
      const emp = empMap.get(found.id);

      return NextResponse.json([{
        ...found,
        role: normalizeRole(found.role),
        region: normalizeRegionName(found.region),
        employeeOrg: emp ? buildEmployeeOrgResponse(emp, found.localOffice) : null,
      }]);
    }

    const regionParam = normalizeRegionName(sp.get('region') || '');
    const roleParam = sp.get('role') || '';
    const includeInactive = sp.get('includeInactive') === '1';
    const keyword = (sp.get('keyword') || '').trim();

    const where: Record<string, any> = {};
    if (!includeInactive) where.isActive = true;
    const roleWhere = roleParam === 'REGION' ? { in: [...REGION_ROLE_VALUES] } : roleParam;

    if (user.role === 'HQ') {
      if (regionParam) where.region = { in: getRegionNameVariants(regionParam) };
      if (roleParam) where.role = roleWhere;
    } else {
      // REGION and LOCAL can only see their own region (effectiveRegion supports overrides)
      where.region = { in: getRegionNameVariants(user.effectiveRegion) };
      if (roleParam) where.role = roleWhere;
    }

    if (keyword) {
      where.OR = [
        { displayName: { contains: keyword } },
        { localOffice: { contains: keyword } },
        { region: { contains: keyword } },
      ];
    }

    const userSelect = {
      id: true,
      username: true,
      displayName: true,
      role: true,
      region: true,
      regionOverride: true,
      localOffice: true,
      currentOrgId: true,
      organization: true,
      company: true,
      isActive: true,
      email: true,
      avatar: true,
      positionName: true,
      employeeStatusName: true,
      leaderName: true,
      mobilePhone: true,
      createdAt: true,
      updatedAt: true,
    } as const;

    const normalUsers = await prisma.user.findMany({
      where,
      select: userSelect,
      orderBy: [{ region: 'asc' }, { isActive: 'desc' }, { displayName: 'asc' }],
    });

    // Add cross-region issue users: they have EMPLOYEE_ANOMALY records in this region, but effectiveRegion ≠ this region
    // so REGION managers can see and handle cross-region cases in their own member list
    const scopeRegion = user.role !== 'HQ' ? user.effectiveRegion : regionParam;
    let crossZoneUsers: typeof normalUsers = [];
    if (scopeRegion && !isHqRegion(scopeRegion) && !roleParam) {
      const anomalyInScope = await prisma.prmRecord.findMany({
        where: { isDeleted: false, relationStatus: 'EMPLOYEE_ANOMALY', region: scopeRegion },
        select: { maintainer: true, filler: true },
      });
      const crossUidSet = new Set<string>();
      for (const rec of anomalyInScope) {
        for (const raw of [rec.maintainer, rec.filler]) {
          if (!raw) continue;
          for (const uid of raw.split(',').map((s) => s.trim()).filter(Boolean)) crossUidSet.add(uid);
        }
      }
      const existingIds = new Set(normalUsers.map((u) => u.id));
      const newUids = Array.from(crossUidSet).filter((uid) => !existingIds.has(uid));
      if (newUids.length > 0) {
        const crossWhere: Record<string, any> = { id: { in: newUids } };
        if (!includeInactive) crossWhere.isActive = true;
        crossZoneUsers = await prisma.user.findMany({ where: crossWhere, select: userSelect });
      }
    }
    const users = [...normalUsers, ...crossZoneUsers];

    // Work out which users have a "cross-region issue": they appear on an EMPLOYEE_ANOMALY record and the record's region ≠ the employee's effective region
    // Note: EMPLOYEE_ANOMALY may be caused by the employee leaving or not existing, which does not count as"Unassigned Region"
    // HQ relationships are naturally maintained across regions (region=HQ, owners from every region); if they took part in the "Unassigned Region" check
    // every HQ relationship owner would be flagged with a region issue, so they are excluded entirely.
    const anomalyRecords = await prisma.prmRecord.findMany({
      where: { isDeleted: false, relationStatus: 'EMPLOYEE_ANOMALY', ...NON_HQ_SCOPE },
      select: { maintainer: true, filler: true, region: true },
    });
    // uid → set of regions of issue records this employee appears on
    const uidAnomalyRegions = new Map<string, Set<string>>();
    for (const rec of anomalyRecords) {
      for (const raw of [rec.maintainer, rec.filler]) {
        if (!raw) continue;
        for (const uid of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
          if (!uidAnomalyRegions.has(uid)) uidAnomalyRegions.set(uid, new Set());
          uidAnomalyRegions.get(uid)!.add(rec.region);
        }
      }
    }

    // The list path does not query MDM live: calling MDM over HTTP for every user was the main cause of 2-3.5s responses.
    // The single-user ?id= path still uses skipMdmApi:false for full enrichment; the list tolerates an empty employeeOrg.
    const empMap = await lookupEmployeesOrg(prisma, users.map((item) => item.id), { skipMdmApi: true });
    const enriched = users.map((item) => {
      const emp = empMap.get(item.id);
      // Flag only when the region of the employee's issue record ≠ the employee's effective region"Unassigned Region"
      const effectiveRegion = normalizeRegionName(item.regionOverride || item.region);
      const anomalyRegions = uidAnomalyRegions.get(String(item.id));
      const hasAnomaly = anomalyRegions
        ? Array.from(anomalyRegions).some((z) => z !== effectiveRegion)
        : false;
      return {
        ...item,
        role: normalizeRole(item.role),
        region: normalizeRegionName(item.region),
        regionOverride: item.regionOverride ? normalizeRegionName(item.regionOverride) : null,
        hasAnomaly,
        employeeOrg: emp ? buildEmployeeOrgResponse(emp, item.localOffice) : null,
      };
    });

    return NextResponse.json(enriched);
  } catch (error) {
    console.error('Failed to fetch users:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t fetch users', error) }, { status: 500 });
  }
}

// POST /api/users
// Member creation rules:
// - HQ can create REGION or LOCAL accounts in any region
// - REGION can create REGION or LOCAL accounts in its own region
// - When creating REGION: id (employee ID), username and email are required; password is optional
// - When creating LOCAL: id (MDM Code = employee ID) is required; passwordHash is always null (AAD sign-in only)
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ' && !isRegionRole(user.role)) {
      return NextResponse.json({ error: 'You do not have permission to add members' }, { status: 403 });
    }

    const body = await request.json();
    const requestedRole = String(body.role || 'LOCAL').trim();
    const displayName = String(body.displayName || '').trim();
    const localOffice = String(body.localOffice || '').trim();
    const requestedCurrentOrgId = body.currentOrgId == null || body.currentOrgId === ''
      ? null
      : Number(body.currentOrgId);
    const organization = String(body.organization || '').trim();
    const company = String(body.company || '').trim();
    const requestedRegion = normalizeRegionName(String(body.region || '').trim());
    // MDM profile fields (passed through from MdmMemberResult)
    const mdmProfile = {
      sapEmployeeNumber: body.sapEmployeeNumber ? String(body.sapEmployeeNumber) : undefined,
      adDomainAccount: body.adDomainAccount ? String(body.adDomainAccount) : undefined,
      positionName: body.positionName ? String(body.positionName) : undefined,
      dutyName: body.dutyName ? String(body.dutyName) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      employeeStatusName: body.employeeStatusName ? String(body.employeeStatusName) : undefined,
      leaderName: body.leaderName ? String(body.leaderName) : undefined,
      mobilePhone: body.mobilePhone ? String(body.mobilePhone) : undefined,
      imUserId: body.imUserId ? String(body.imUserId) : undefined,
      isOrganLeader: body.isOrganLeader === true || body.isOrganLeader === 'true',
      mdmSyncedAt: nowLocal(),
    };
    const region = user.role === 'HQ' ? requestedRegion : normalizeRegionName(user.effectiveRegion);

    if (!displayName) {
      return NextResponse.json({ error: 'Member name is required' }, { status: 400 });
    }
    if (!region) {
      return NextResponse.json({ error: 'Region is required' }, { status: 400 });
    }

    // Create an HQ account (HQ): only HQ can add from MDM search results
    if (requestedRole === 'HQ') {
      if (user.role !== 'HQ') {
        return NextResponse.json({ error: 'You do not have permission to create HQ accounts' }, { status: 403 });
      }

      const employeeId = String(body.id || '').trim();
      if (!employeeId) {
        return NextResponse.json({ error: 'Employee ID is required' }, { status: 400 });
      }

      const username = String(body.username || '').trim();
      const email = String(body.email || '').trim().toLowerCase() || null;

      if (!username) {
        return NextResponse.json({ error: 'The HQ account username (email prefix) is required' }, { status: 400 });
      }
      if (!email) {
        return NextResponse.json({ error: 'The HQ account work email is required' }, { status: 400 });
      }

      const idConflict = await prisma.user.findUnique({
        where: { id: employeeId },
        select: { id: true, username: true, displayName: true, role: true, region: true, localOffice: true, email: true, isActive: true },
      });
      if (idConflict) {
        return NextResponse.json({ error: 'Already a member', user: idConflict }, { status: 409 });
      }
      const usernameConflict = await prisma.user.findUnique({ where: { username }, select: { id: true } });
      if (usernameConflict) {
        return NextResponse.json({ error: 'This username is taken; please choose another' }, { status: 409 });
      }
      const emailConflict = await prisma.user.findFirst({ where: { email }, select: { id: true } });
      if (emailConflict) {
        return NextResponse.json({ error: 'This email is already linked to another account' }, { status: 409 });
      }

      const created = await prisma.user.create({
        data: {
          id: employeeId,
          username,
          passwordHash: null,
          displayName,
          role: 'HQ',
          region: normalizeRegionName(region),
          localOffice,
          organization,
          company,
          email,
          isActive: true,
          ...mdmProfile,
        },
        select: { id: true, username: true, displayName: true, role: true, region: true, localOffice: true, organization: true, company: true, isActive: true, email: true, avatar: true },
      });

      return NextResponse.json({
        message: 'HQ account created',
        created: true,
        user: created,
      });
    }

    // Create a region account (REGION): HQ can create in any region; REGION only in its own region
    if (requestedRole === 'REGION') {
      if (user.role !== 'HQ' && !isRegionRole(user.role)) {
        return NextResponse.json({ error: 'You do not have permission to create region admins' }, { status: 403 });
      }
      if (isRegionRole(user.role) && normalizeRegionName(region) !== normalizeRegionName(user.effectiveRegion)) {
        return NextResponse.json({ error: 'Region admins can only create accounts in their own region' }, { status: 403 });
      }

      // id must be the employee ID; no fallback to username
      const employeeId = String(body.id || '').trim();
      if (!employeeId) {
        return NextResponse.json({ error: 'Employee ID is required' }, { status: 400 });
      }

      const username = String(body.username || '').trim();
      const email = String(body.email || '').trim().toLowerCase() || null;
      // Only HQ can set an initial password for region accounts
      const password = user.role === 'HQ' ? String(body.password || '').trim() : '';

      if (!username) {
        return NextResponse.json({ error: 'The region admin username (email prefix) is required' }, { status: 400 });
      }
      if (!email) {
        return NextResponse.json({ error: 'The region admin work email is required' }, { status: 400 });
      }

      // Conflict check
      const idConflict = await prisma.user.findUnique({
        where: { id: employeeId },
        select: { id: true, username: true, displayName: true, role: true, region: true, localOffice: true, email: true, isActive: true },
      });
      if (idConflict) {
        // An active REGION account already exists → real conflict, reject
        if (idConflict.isActive && isRegionRole(idConflict.role)) {
          return NextResponse.json({ error: 'Already a member', user: idConflict }, { status: 409 });
        }
        if (user.role !== 'HQ') {
          if (normalizeRole(idConflict.role) === 'HQ') {
            return NextResponse.json({ error: 'This person has an HQ account; ask HQ to change it' }, { status: 403 });
          }
          if (idConflict.isActive && normalizeRegionName(idConflict.region) !== normalizeRegionName(user.effectiveRegion)) {
            return NextResponse.json({ error: 'This person is an active member in another region; ask HQ to move them' }, { status: 403 });
          }
        }
        const takenUsername = username && username !== idConflict.username
          ? await prisma.user.findFirst({ where: { username, NOT: { id: employeeId } }, select: { id: true } })
          : null;
        if (takenUsername) {
          return NextResponse.json({ error: 'This username is taken; please choose another' }, { status: 409 });
        }
        const takenEmail = email && email !== idConflict.email
          ? await prisma.user.findFirst({ where: { email, NOT: { id: employeeId } }, select: { id: true } })
          : null;
        if (takenEmail) {
          return NextResponse.json({ error: 'This email is already linked to another account' }, { status: 409 });
        }
        // All other cases (inactive with any role / active LOCAL) → upgrade to REGION and activate
        const reactivated = await prisma.user.update({
          where: { id: employeeId },
          data: {
            isActive: true,
            role: 'REGION',
            region: normalizeRegionName(region),
            localOffice: '',
            displayName,
            username: username || idConflict.username,
            email: email || idConflict.email,
            organization,
            company,
            ...mdmProfile,
          },
          select: { id: true, username: true, displayName: true, role: true, region: true, localOffice: true, organization: true, company: true, isActive: true, email: true, avatar: true },
        });
        const wasUpgraded = idConflict.isActive && !isRegionRole(idConflict.role);
        return NextResponse.json({
          message: wasUpgraded ? 'Account upgraded to a region admin' : 'Account reactivated',
          created: false,
          reactivated: true,
          user: reactivated,
          ...(password ? { initialPassword: password } : {}),
        });
      }
      const usernameConflict = await prisma.user.findUnique({ where: { username }, select: { id: true } });
      if (usernameConflict) {
        return NextResponse.json({ error: 'This username is taken; please choose another' }, { status: 409 });
      }
      const emailConflict = await prisma.user.findFirst({ where: { email }, select: { id: true } });
      if (emailConflict) {
        return NextResponse.json({ error: 'This email is already linked to another account' }, { status: 409 });
      }

      const created = await prisma.user.create({
        data: {
          id: employeeId,
          username,
          // Password is optional: if provided, set the hash, otherwise null (AAD sign-in only)
          passwordHash: password ? hashPassword(password) : null,
          displayName,
          role: 'REGION',
          region: normalizeRegionName(region),
          localOffice: '',
          organization,
          company,
          email,
          isActive: true,
          ...mdmProfile,
        },
        select: { id: true, username: true, displayName: true, role: true, region: true, localOffice: true, organization: true, company: true, isActive: true, email: true, avatar: true },
      });

      return NextResponse.json({
        message: 'Region admin created',
        created: true,
        user: created,
        ...(password ? { initialPassword: password } : {}),
      });
    }

    // Create a local office account (LOCAL, default path)
    // LOCAL accounts always have a null passwordHash; AAD sign-in only
    const mdmCode = String(body.id || '').trim();
    const username = String(body.username || '').trim();
    const email = String(body.email || '').trim() || null;

    if (!mdmCode) {
      return NextResponse.json({ error: 'MDM  employee ID is required' }, { status: 400 });
    }
    const dbUsername = username || `mdm_${mdmCode}`;

    let localRegion = normalizeRegionName(region);
    let resolvedCurrentOrgId: number | null = null;
    let resolvedLocalOffice = localOffice;

    if (requestedCurrentOrgId == null) {
      return NextResponse.json({ error: 'Please create the account from the office list' }, { status: 400 });
    }

    if (requestedCurrentOrgId != null) {
      if (!Number.isInteger(requestedCurrentOrgId) || requestedCurrentOrgId <= 0) {
        return NextResponse.json({ error: 'Invalid office parameter' }, { status: 400 });
      }

      const matchedOrg = await prisma.orgDict.findUnique({
        where: { id: requestedCurrentOrgId },
        select: { id: true, region: true, orgName: true, isActive: true },
      });
      if (!matchedOrg || !matchedOrg.isActive) {
        return NextResponse.json({ error: 'Office not found or inactive' }, { status: 400 });
      }
      const matchedOrgRegion = normalizeRegionName(matchedOrg.region);
      if (matchedOrgRegion !== normalizeRegionName(region)) {
        return NextResponse.json({ error: 'You can only create accounts under offices in your region' }, { status: 403 });
      }
      const activeAccountCount = await prisma.user.count({
        where: { currentOrgId: matchedOrg.id, isActive: true, role: 'LOCAL', id: { not: mdmCode } },
      });
      if (activeAccountCount >= MAX_LOCAL_ACCOUNTS_PER_ORG) {
        return NextResponse.json({ error: `This office already has  ${MAX_LOCAL_ACCOUNTS_PER_ORG}  accounts; each office can have at most  ${MAX_LOCAL_ACCOUNTS_PER_ORG}  accounts` }, { status: 409 });
      }

      resolvedCurrentOrgId = matchedOrg.id;
      resolvedLocalOffice = matchedOrg.orgName;
      localRegion = matchedOrgRegion;
    }

    const existing = await prisma.user.findUnique({
      where: { id: mdmCode },
      select: { id: true, username: true, displayName: true, role: true, region: true, localOffice: true, currentOrgId: true, email: true, isActive: true },
    });

    if (username) {
      const usernameConflict = await prisma.user.findFirst({
        where: { username, NOT: { id: mdmCode } },
        select: { id: true },
      });
      if (usernameConflict) {
        return NextResponse.json({ error: 'This MDM domain account is already linked to another user' }, { status: 409 });
      }
    }

    if (email) {
      const emailConflict = await prisma.user.findFirst({
        where: { email, NOT: { id: mdmCode } },
        select: { id: true },
      });
      if (emailConflict) {
        return NextResponse.json({ error: 'This email is already linked to another account' }, { status: 409 });
      }
    }

    if (existing) {
      if (user.role !== 'HQ' && normalizeRole(existing.role) === 'HQ') {
        return NextResponse.json({ error: 'This person has an HQ account; ask HQ to change it' }, { status: 403 });
      }
      if (existing.isActive) {
        return NextResponse.json({
          message: 'Already a member',
          created: false,
          user: { ...existing, role: normalizeRole(existing.role), region: normalizeRegionName(existing.region), username },
        });
      }
      const restored = await prisma.user.update({
        where: { id: existing.id },
        data: {
          role: 'LOCAL',
          username: dbUsername,
          displayName,
          region: localRegion,
          localOffice: resolvedLocalOffice,
          currentOrgId: resolvedCurrentOrgId,
          organization,
          company,
          email,
          isActive: true,
          ...mdmProfile,
        },
        select: { id: true, username: true, displayName: true, role: true, region: true, localOffice: true, currentOrgId: true, organization: true, company: true, email: true, isActive: true },
      });

      return NextResponse.json({
        message: 'Member restored and added to the list',
        created: false,
        user: { ...restored, role: normalizeRole(restored.role), region: normalizeRegionName(restored.region), username },
      });
    }

    const created = await prisma.user.create({
      data: {
        id: mdmCode,
        username: dbUsername,
        passwordHash: null, // LOCAL accounts have no password; AAD sign-in only
        displayName,
        role: 'LOCAL',
        region: localRegion,
        localOffice: resolvedLocalOffice,
        currentOrgId: resolvedCurrentOrgId,
        organization,
        company,
        email,
        isActive: true,
        ...mdmProfile,
      },
      select: { id: true, username: true, displayName: true, role: true, region: true, localOffice: true, currentOrgId: true, organization: true, company: true, email: true, isActive: true },
    });

    return NextResponse.json({
      message: 'Member added with entry access',
      created: true,
      user: { ...created, role: normalizeRole(created.role), region: normalizeRegionName(created.region), username },
    });
  } catch (error) {
    console.error('Failed to add member:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t add member', error) }, { status: 500 });
  }
}

// PATCH /api/users
// Member management actions:
// - pause / remove -> isActive = false
// - resume / enable -> isActive = true
// - upgrade -> role = REGION
// - downgrade -> role = LOCAL
// HQ can manage HQ / REGION / LOCAL; REGION can only manage LOCAL in its own region LOCAL
export async function PATCH(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ' && !isRegionRole(user.role)) {
      return NextResponse.json({ error: 'You do not have permission to change user access' }, { status: 403 });
    }

    const body = await request.json();
    const userId = String(body.userId || '').trim();
    const action = String(body.action || '');

    const validActions = ['pause', 'resume', 'remove', 'enable', 'delete', 'setRegionOverride', 'clearRegionOverride'];
    if (!userId || !validActions.includes(action)) {
      return NextResponse.json({ error: 'Incomplete request parameters' }, { status: 400 });
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, region: true, regionOverride: true, localOffice: true, displayName: true, username: true, isActive: true },
    });

    if (!targetUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    if (userId === user.id && (action === 'pause' || action === 'remove' || action === 'delete')) {
      return NextResponse.json({ error: 'You cannot deactivate or delete the account you are signed in with' }, { status: 400 });
    }

    // Region override: HQ can set or clear it for anyone. A region admin can only claim a local member into
    // its own region, or release one it claimed; never its own account or another admin's, since the
    // override decides which region's data that account sees.
    if ((action === 'setRegionOverride' || action === 'clearRegionOverride') && user.role !== 'HQ') {
      if (targetUser.id === user.id || normalizeRole(targetUser.role) !== 'LOCAL') {
        return NextResponse.json({ error: 'Region admins can only reassign local members' }, { status: 403 });
      }
    }

    if (action === 'setRegionOverride') {
      if (user.role !== 'HQ' && !isRegionRole(user.role)) {
        return NextResponse.json({ error: 'You do not have permission to change region assignment' }, { status: 403 });
      }
      const newOverride = normalizeRegionName(String(body.regionOverride || '').trim());
      if (!newOverride) {
        return NextResponse.json({ error: 'regionOverride  is required' }, { status: 400 });
      }
      if (user.role !== 'HQ' && newOverride !== normalizeRegionName(user.effectiveRegion)) {
        return NextResponse.json({ error: 'You can only assign members to your own region' }, { status: 403 });
      }
      await prisma.user.update({ where: { id: userId }, data: { regionOverride: newOverride } });

      // Recalculate this user's EMPLOYEE_ANOMALY records
      await reevaluateUserRelationStatuses(userId);

      return NextResponse.json({ message: 'Region assignment updated', regionOverride: newOverride });
    }

    if (action === 'clearRegionOverride') {
      if (user.role !== 'HQ' && normalizeRegionName(targetUser.regionOverride) !== normalizeRegionName(user.effectiveRegion)) {
        return NextResponse.json({ error: 'Only HQ or whoever set this override can clear it' }, { status: 403 });
      }
      await prisma.user.update({ where: { id: userId }, data: { regionOverride: null } });

      // Recalculate this user's records
      await reevaluateUserRelationStatuses(userId);

      return NextResponse.json({ message: 'Region assignment restored to the MDM default' });
    }

    if (normalizeRole(targetUser.role) === 'HQ') {
      if (user.role !== 'HQ') {
        return NextResponse.json({ error: 'You do not have permission to manage HQ accounts' }, { status: 403 });
      }
      if (action === 'delete') {
        await prisma.$transaction([
          prisma.updateRequest.updateMany({ where: { approvedByUserId: userId }, data: { approvedByUserId: null } }),
          prisma.deleteRequest.updateMany({ where: { approvedByUserId: userId }, data: { approvedByUserId: null } }),
          prisma.transferRequest.updateMany({ where: { approvedByUserId: userId }, data: { approvedByUserId: null } }),
          prisma.updateRequest.deleteMany({ where: { requestedByUserId: userId } }),
          prisma.deleteRequest.deleteMany({ where: { requestedByUserId: userId } }),
          prisma.transferRequest.deleteMany({ where: { OR: [{ requestedByUserId: userId }, { fromUserId: userId }, { toUserId: userId }] } }),
          prisma.notification.deleteMany({ where: { userId } }),
          prisma.user.delete({ where: { id: userId } }),
        ]);
        return NextResponse.json({ message: 'HQ account deleted' });
      }

      const nextIsActive = action === 'resume' || action === 'enable';
      const updated = await prisma.user.update({
        where: { id: userId },
        data: { isActive: nextIsActive },
        select: { id: true, displayName: true, role: true, region: true, localOffice: true, isActive: true },
      });

      return NextResponse.json({
        message: nextIsActive ? 'HQ account access restored' : 'HQ account access deactivated',
        user: updated,
      });
    }
    if (isRegionRole(user.role) && normalizeRegionName(targetUser.region) !== normalizeRegionName(user.effectiveRegion)) {
      return NextResponse.json({ error: 'You do not have permission to manage users in other regions' }, { status: 403 });
    }

    if (targetUser.role !== 'LOCAL' && !isRegionRole(targetUser.role)) {
      return NextResponse.json({ error: 'Only local and region accounts can be deactivated, restored or deleted' }, { status: 400 });
    }

    if (action === 'delete') {
      await prisma.$transaction([
        // Clear nullable approver references
        prisma.updateRequest.updateMany({ where: { approvedByUserId: userId }, data: { approvedByUserId: null } }),
        prisma.deleteRequest.updateMany({ where: { approvedByUserId: userId }, data: { approvedByUserId: null } }),
        prisma.transferRequest.updateMany({ where: { approvedByUserId: userId }, data: { approvedByUserId: null } }),
        // Delete approval records where this user is requester / transferor / recipient
        prisma.updateRequest.deleteMany({ where: { requestedByUserId: userId } }),
        prisma.deleteRequest.deleteMany({ where: { requestedByUserId: userId } }),
        prisma.transferRequest.deleteMany({ where: { OR: [{ requestedByUserId: userId }, { fromUserId: userId }, { toUserId: userId }] } }),
        // Delete this user's notifications
        prisma.notification.deleteMany({ where: { userId } }),
        // Delete the user
        prisma.user.delete({ where: { id: userId } }),
      ]);
      return NextResponse.json({ message: isRegionRole(targetUser.role) ? 'Region admin deleted' : 'Member deleted' });
    }

    const nextIsActive = action === 'resume' || action === 'enable';

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { isActive: nextIsActive },
      select: { id: true, displayName: true, role: true, region: true, localOffice: true, isActive: true },
    });

    return NextResponse.json({
      message: nextIsActive
        ? isRegionRole(targetUser.role) ? 'Region admin access restored' : 'Member access restored'
        : isRegionRole(targetUser.role) ? 'Region admin access deactivated' : 'Member access deactivated',
      user: updated,
    });
  } catch (error) {
    console.error('Failed to update user access:', error);
    return NextResponse.json({ error: publicErrorMessage('Couldn’t update user access', error) }, { status: 500 });
  }
}
