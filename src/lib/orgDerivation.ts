import type { PrismaClient } from '@prisma/client';
import type { SessionUser } from './auth';
import { resolveOrgCompanyBatch, type OrgCompany, type ResolveOrgCompanyOptions } from './mdmEmployeeOrg';
import { getEmployeeStatus } from './employeeStatus';

// ─── Business line anchor (keep in sync with maintainerDerivedFields.ts) ───

// Org-path codes whose business line sits one level deeper than usual, e.g.
// { level: 3, code: '<org code>', anchorLevel: 4 }. Empty by default.
const MILITARY_BRANCH_OVERRIDES: ReadonlyArray<{ level: number; code: string; anchorLevel: number }> = [];

function deriveMilitaryBranchAnchor(orgPathCode: string): string {
  if (!orgPathCode) return '';
  const levels = orgPathCode.split('-').filter(Boolean);
  if (levels.length < 3) return '';
  let anchorIdx = 2;
  for (const rule of MILITARY_BRANCH_OVERRIDES) {
    const levelIdx = rule.level - 1;
    if (levelIdx < levels.length && levels[levelIdx] === rule.code) {
      anchorIdx = rule.anchorLevel - 1;
    }
  }
  if (anchorIdx >= levels.length) return '';
  return levels[anchorIdx];
}

// ─── Org label keyword matching ─────────────────────────────────────────

const BRANCH_KEYWORD_MAP: ReadonlyArray<[keyword: string, label: string]> = [
  ['Government Affairs', 'Government Affairs'],
  ['Marketing', 'Marketing'],
  ['Sales', 'Sales'],
  ['Customer Service', 'Customer Service'],
  ['Operations', 'Operations'],
  ['Partnerships', 'Partnerships'],
  ['Finance', 'Finance'],
  ['Legal', 'Legal & Compliance'],
  ['Brand & PR', 'Brand & PR'],
  ['Technology', 'Technology'],
  ['Investor Relations', 'Investor Relations'],
  ['Region', 'Region'],
];

// "All organizations" filter grouping: orgs with the same name are merged across regions
export function orgFilterGroupName(orgName: string | null | undefined): string {
  return String(orgName ?? '').trim();
}

export const INVALID_MAINTAINER_ORG_LABELS = new Set([
  'Owner Inactive',
  'Owner Changed',
  'Left Company',
  '',
]);

export interface OrgLabelResult {
  label: string;
  status: 'ok' | 'anomaly';
  reason?: string;
}

function normalizeText(value?: string | null): string {
  return String(value ?? '').trim();
}

function uniqueTexts(values: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const text = normalizeText(value);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    result.push(text);
  }
  return result;
}


export function isValidMaintainerOrgLabel(label: string): boolean {
  return !INVALID_MAINTAINER_ORG_LABELS.has(normalizeText(label));
}

function deriveOrganizationLabelFromCandidates(params: {
  militaryBranchName?: string;
  secondaryOrgName?: string;
  rawOrganizationName?: string;
  rawDepartmentName?: string;
  rawCompanyName?: string;
  extraCandidates?: string[];
}): OrgLabelResult {
  const militaryBranchName = normalizeText(params.militaryBranchName);
  const secondaryOrgName = normalizeText(params.secondaryOrgName);
  const rawOrganizationName = normalizeText(params.rawOrganizationName);
  const rawDepartmentName = normalizeText(params.rawDepartmentName);
  const rawCompanyName = normalizeText(params.rawCompanyName);
  const extraCandidates = uniqueTexts(params.extraCandidates || []);
  const detectCandidates = uniqueTexts([
    militaryBranchName,
    secondaryOrgName,
    rawOrganizationName,
    rawDepartmentName,
    rawCompanyName,
    ...extraCandidates,
  ]);
  const codeCandidates = uniqueTexts([
    secondaryOrgName,
    rawOrganizationName,
    rawDepartmentName,
    rawCompanyName,
    militaryBranchName,
    ...extraCandidates,
  ]);

  if (detectCandidates.length === 0) {
    return { label: '', status: 'anomaly', reason: 'Missing organization info' };
  }

  for (const candidate of detectCandidates) {
    for (const [keyword, label] of BRANCH_KEYWORD_MAP) {
      if (candidate.includes(keyword)) return { label, status: 'ok' };
    }
  }

  return { label: 'Other', status: 'ok' };
}

export function deriveOrganizationLabel(
  militaryBranchName: string,
  secondaryOrgName: string,
  extraCandidates: string[] = [],
): OrgLabelResult {
  return deriveOrganizationLabelFromCandidates({ militaryBranchName, secondaryOrgName, extraCandidates });
}

export function buildMaintainerOrgDisplayFromStoredFields(record: {
  maintainerOrg?: string | null;
  maintainerMilitaryBranchName?: string | null;
  maintainerSecondaryOrgName?: string | null;
}): string {
  const storedLabel = normalizeText(record.maintainerOrg);
  if (storedLabel) return storedLabel;

  const branchNames = String(record.maintainerMilitaryBranchName || '').split(' / ').map((item) => item.trim());
  const secondaryNames = String(record.maintainerSecondaryOrgName || '').split(' / ').map((item) => item.trim());
  const size = Math.max(branchNames.length, secondaryNames.length);
  const labels: string[] = [];

  for (let i = 0; i < size; i++) {
    const result = deriveOrganizationLabel(branchNames[i] || '', secondaryNames[i] || '');
    if (result.status === 'ok' && isValidMaintainerOrgLabel(result.label) && !labels.includes(result.label)) {
      labels.push(result.label);
    }
  }

  return labels.join(',');
}

// ─── Employee org lookup (three tiers: MDM JSON → User → MDM API) ────────────

export interface EmployeeOrgInfo {
  exists: boolean;
  /**
   * Where the evidence that "this person exists" comes from:
   * - 'mdm'        MDM MDM recognizes the employee ID (MDM JSON from the client or the MDM API); most trustworthy
   * - 'user'       MDM not found in MDM, but the Interorbit account has synced org data
   * - 'user-empty' MDM not found in MDM, and Interorbit only has an empty shell account (usually auto-created by an old import); not evidence that the person exists
   */
  evidence?: 'mdm' | 'user' | 'user-empty';
  region: string;
  isActive: boolean;
  organization: string;
  company: string;
  rawOrganizationName?: string;
  rawCompanyName?: string;
  rawDepartmentName?: string;
  employeeStatusName?: string;
  militaryBranchCode: string;
  militaryBranchName: string;
  secondaryOrgCode: string;
  secondaryOrgName: string;
  derivedRegionCode: string;
  derivedRegionName: string;
}

const EMPTY_EMPLOYEE: EmployeeOrgInfo = {
  exists: false, region: '', isActive: false, organization: '', company: '',
  rawOrganizationName: '', rawCompanyName: '', rawDepartmentName: '',
  employeeStatusName: '',
  militaryBranchCode: '', militaryBranchName: '',
  secondaryOrgCode: '', secondaryOrgName: '',
  derivedRegionCode: '', derivedRegionName: '',
};

export interface LookupOptions {
  maintainerRaw?: string;
  skipMdmApi?: boolean;
  orgCompanyCache?: Map<string, OrgCompany>;
  mdmConcurrency?: number;
}

export async function lookupEmployeesOrg(
  prisma: PrismaClient,
  uids: string[],
  options?: LookupOptions,
): Promise<Map<string, EmployeeOrgInfo>> {
  const result = new Map<string, EmployeeOrgInfo>();
  if (!uids.length) return result;

  // Step 1: three-tier lookup for each UID's organization/company code
  const ocMap = await resolveOrgCompanyBatch(prisma, uids, {
    maintainerRaw: options?.maintainerRaw,
    skipMdmApi: options?.skipMdmApi,
    cache: options?.orgCompanyCache,
    mdmConcurrency: options?.mdmConcurrency,
  } satisfies ResolveOrgCompanyOptions);

  // Step 2: read region/isActive from the User table (only Interorbit account holders have one)
  const users = await prisma.user.findMany({
    where: { id: { in: uids } },
    select: { id: true, region: true, regionOverride: true, isActive: true },
  });
  const userMap = new Map(users.map((u) => [u.id, u]));

  // Step 3: collect every code that needs an MdmOrganization lookup
  const orgCodes: string[] = [];
  const companyCodes: string[] = [];
  for (const uid of uids) {
    const oc = ocMap.get(uid);
    if (oc?.organization) orgCodes.push(oc.organization);
    if (oc?.company) companyCodes.push(oc.company);
  }
  const allCodes = Array.from(new Set([...orgCodes, ...companyCodes]));

  const mdmOrgs = allCodes.length > 0
    ? await prisma.mdmOrganization.findMany({ where: { code: { in: allCodes }, isActive: true } })
    : [];
  const mdmOrgMap = new Map(mdmOrgs.map((o) => [o.code, o]));

  // Step 4: derive business-unit anchors and collect anchor codes still to look up
  const anchorCodesToFetch: string[] = [];
  const perUidAnchor = new Map<string, string>();

  for (const uid of uids) {
    const oc = ocMap.get(uid);
    const orgRecord = oc?.organization ? mdmOrgMap.get(oc.organization) : undefined;
    const anchor = orgRecord ? deriveMilitaryBranchAnchor(orgRecord.orgPathCode) : '';
    perUidAnchor.set(uid, anchor);
    if (anchor && !mdmOrgMap.has(anchor)) anchorCodesToFetch.push(anchor);
  }

  if (anchorCodesToFetch.length > 0) {
    const extras = await prisma.mdmOrganization.findMany({
      where: { code: { in: Array.from(new Set(anchorCodesToFetch)) }, isActive: true },
    });
    for (const o of extras) mdmOrgMap.set(o.code, o);
  }

  // Step 5: look up OrgRegionMapping
  const uniqueOrgCodes = Array.from(new Set(orgCodes));
  const regionMappings = uniqueOrgCodes.length > 0
    ? await prisma.orgRegionMapping.findMany({ where: { code: { in: uniqueOrgCodes }, isActive: true } })
    : [];
  const regionMap = new Map(regionMappings.map((m) => [m.code, m]));

  // Step 6: assemble EmployeeOrgInfo
  for (const uid of uids) {
    const oc = ocMap.get(uid);
    const hasOrgValue = Boolean(
      oc?.organization || oc?.company || oc?.organizationName || oc?.companyName || oc?.departmentName || oc?.department,
    );
    if (!oc || !hasOrgValue) {
      const u = userMap.get(uid);
      if (u) {
        result.set(uid, {
          ...EMPTY_EMPLOYEE,
          exists: true,
          evidence: 'user-empty',
          region: u.regionOverride || u.region || '',
          isActive: u.isActive,
        });
      } else {
        result.set(uid, { ...EMPTY_EMPLOYEE });
      }
      continue;
    }

    const u = userMap.get(uid);
    const anchor = perUidAnchor.get(uid) || '';
    const anchorOrg = anchor ? mdmOrgMap.get(anchor) : undefined;
    const compOrg = oc.company ? mdmOrgMap.get(oc.company) : undefined;
    const zm = oc.organization ? regionMap.get(oc.organization) : undefined;

    result.set(uid, {
      exists: true,
      evidence: oc.source === 'user' ? 'user' : 'mdm',
      region: u?.regionOverride || u?.region || zm?.region || '',
      isActive: u ? u.isActive : true,
      organization: oc.organization,
      company: oc.company,
      rawOrganizationName: oc.organizationName || '',
      rawCompanyName: oc.companyName || '',
      rawDepartmentName: oc.departmentName || oc.department || '',
      employeeStatusName: oc.employeeStatusName || '',
      militaryBranchCode: anchor,
      militaryBranchName: anchorOrg?.name || '',
      secondaryOrgCode: compOrg?.code || '',
      secondaryOrgName: compOrg ? (compOrg.abbreviation || compOrg.name) : '',
      derivedRegionCode: zm?.regionCode || '',
      derivedRegionName: zm?.region || '',
    });
  }

  return result;
}

export function collectOrgNameCandidates(emp: EmployeeOrgInfo): string[] {
  return uniqueTexts([
    emp.militaryBranchName,
    emp.secondaryOrgName,
    emp.rawOrganizationName,
    emp.rawDepartmentName,
    emp.rawCompanyName,
  ]);
}

export function deriveOrganizationLabelFromEmployee(emp: EmployeeOrgInfo): OrgLabelResult {
  return deriveOrganizationLabelFromCandidates({
    militaryBranchName: emp.militaryBranchName,
    secondaryOrgName: emp.secondaryOrgName,
    rawOrganizationName: emp.rawOrganizationName,
    rawDepartmentName: emp.rawDepartmentName,
    rawCompanyName: emp.rawCompanyName,
  });
}

// ─── Derive a relationship's org label ──────────────────────────────────────────────

export interface PerUidOrgResult {
  uid: string;
  label: string;
  status: 'ok' | 'anomaly';
  reason?: string;
}

export interface RecordOrgDerivationResult {
  maintainerOrg: string;
  maintainerOrgId: null;
  maintainerDerivedRegionCode: string;
  maintainerDerivedRegionName: string;
  maintainerMilitaryBranchCode: string;
  maintainerMilitaryBranchName: string;
  maintainerSecondaryOrgCode: string;
  maintainerSecondaryOrgName: string;
  perUid: PerUidOrgResult[];
  hasAnomaly: boolean;
  anomalyErrors: string[];
}

export interface DeriveOptions extends LookupOptions {
  tolerateMissing?: boolean;
  recordRegion?: string;
  fillerUids?: string[];
  fillerRaw?: string;
}

export interface EmployeeAnomalyDetail {
  uid: string;
  role: 'maintainer' | 'filler';
  reason: string;
}

interface PeopleAnomalyOptions extends LookupOptions {
  fillerRaw?: string;
}

function getEmployeeRegion(emp: EmployeeOrgInfo): string {
  return normalizeText(emp.region || emp.derivedRegionName);
}

export function getEmployeeAnomalyReason(
  uid: string,
  emp: EmployeeOrgInfo | undefined,
  recordRegion: string,
): string {
  const targetRegion = normalizeText(recordRegion);
  if (!targetRegion) return `Record is missing its region`;
  if (!emp || !emp.exists) return `Employee ${uid} does not exist in the system or MDM`;
  const mdmStatus = getEmployeeStatus({ employeeStatusName: emp.employeeStatusName });
  if (mdmStatus === 'resigned') {
    return `Employee ${uid} has left the company: ${emp.employeeStatusName}`;
  }
  return '';
}

export function buildPeopleAnomalyResult(
  recordRegion: string,
  maintainerUids: string[],
  fillerUids: string[],
  empMap: Map<string, EmployeeOrgInfo>,
): { hasAnomaly: boolean; errors: string[]; details: EmployeeAnomalyDetail[]; empMap: Map<string, EmployeeOrgInfo> } {
  const details: EmployeeAnomalyDetail[] = [];
  const check = (uid: string, role: EmployeeAnomalyDetail['role']) => {
    const reason = getEmployeeAnomalyReason(uid, empMap.get(uid), recordRegion);
    if (reason) details.push({ uid, role, reason });
  };
  maintainerUids.forEach(uid => check(uid, 'maintainer'));
  fillerUids.forEach(uid => check(uid, 'filler'));
  return {
    hasAnomaly: details.length > 0,
    errors: details.map(item => `${item.role === 'maintainer' ? 'Owner' : 'Filler'} ${item.uid}: ${item.reason}`),
    details,
    empMap,
  };
}

export async function checkRecordPeopleAnomaly(
  prisma: PrismaClient,
  recordRegion: string,
  maintainerUids: string[],
  fillerUids: string[] = [],
  options?: PeopleAnomalyOptions,
): Promise<{ hasAnomaly: boolean; errors: string[]; details: EmployeeAnomalyDetail[]; empMap: Map<string, EmployeeOrgInfo> }> {
  const allUids = Array.from(new Set([...maintainerUids, ...fillerUids]));
  const combinedRaw = [options?.maintainerRaw, options?.fillerRaw].filter(Boolean);
  let maintainerRaw = options?.maintainerRaw;
  if (combinedRaw.length === 2) {
    try {
      const mArr = JSON.parse(combinedRaw[0] || '');
      const fArr = JSON.parse(combinedRaw[1] || '');
      if (Array.isArray(mArr) && Array.isArray(fArr)) maintainerRaw = JSON.stringify([...mArr, ...fArr]);
    } catch { /* keep original */ }
  }
  const empMap = await lookupEmployeesOrg(prisma, allUids, {
    ...options,
    maintainerRaw: maintainerRaw || options?.maintainerRaw,
  });
  return buildPeopleAnomalyResult(recordRegion, maintainerUids, fillerUids, empMap);
}

export async function deriveRecordOrganizations(
  prisma: PrismaClient,
  maintainerUids: string[],
  employeeCache?: Map<string, EmployeeOrgInfo>,
  options?: DeriveOptions,
): Promise<RecordOrgDerivationResult> {
  const emptyResult: RecordOrgDerivationResult = {
    maintainerOrg: '', maintainerOrgId: null,
    maintainerDerivedRegionCode: '', maintainerDerivedRegionName: '',
    maintainerMilitaryBranchCode: '', maintainerMilitaryBranchName: '',
    maintainerSecondaryOrgCode: '', maintainerSecondaryOrgName: '',
    perUid: [], hasAnomaly: false, anomalyErrors: [],
  };
  if (!maintainerUids.length) return emptyResult;

  const fillerUids = options?.fillerUids || [];
  const allUids = Array.from(new Set([...maintainerUids, ...fillerUids]));
  let peopleAnomaly: Awaited<ReturnType<typeof checkRecordPeopleAnomaly>>;
  if (employeeCache && allUids.every((uid) => employeeCache.has(uid))) {
    peopleAnomaly = buildPeopleAnomalyResult(options?.recordRegion || '', maintainerUids, fillerUids, employeeCache);
  } else {
    peopleAnomaly = await checkRecordPeopleAnomaly(
      prisma,
      options?.recordRegion || '',
      maintainerUids,
      fillerUids,
      options,
    );
    if (employeeCache) {
      peopleAnomaly.empMap.forEach((v, k) => employeeCache.set(k, v));
    }
  }
  const empMap = peopleAnomaly.empMap;

  const perUid: PerUidOrgResult[] = [];
  const anomalyErrors: string[] = [];
  const regionCodes: string[] = [];
  const regionNames: string[] = [];
  const branchCodes: string[] = [];
  const branchNames: string[] = [];
  const secOrgCodes: string[] = [];
  const secOrgNames: string[] = [];

  for (const uid of maintainerUids) {
    const emp = empMap.get(uid);
    if (!emp || !emp.exists) {
      if (options?.tolerateMissing) continue;
      perUid.push({ uid, label: '', status: 'anomaly', reason: `Employee ${uid} does not exist in the system` });
      anomalyErrors.push(`Employee ${uid} does not exist in the system`);
      continue;
    }

    const empRegion = emp.region || emp.derivedRegionName;
    if (!empRegion) {
      perUid.push({ uid, label: '', status: 'anomaly', reason: `Employee ${uid} has no region` });
      anomalyErrors.push(`Employee ${uid} has no region`);
      continue;
    }

    const peopleReason = getEmployeeAnomalyReason(uid, emp, options?.recordRegion || '');
    if (peopleReason) {
      perUid.push({ uid, label: '', status: 'anomaly', reason: peopleReason });
      continue;
    }

    const orgResult = deriveOrganizationLabelFromEmployee(emp);
    regionCodes.push(emp.derivedRegionCode);
    regionNames.push(emp.derivedRegionName);
    branchCodes.push(emp.militaryBranchCode);
    branchNames.push(emp.militaryBranchName);
    secOrgCodes.push(emp.secondaryOrgCode);
    secOrgNames.push(emp.secondaryOrgName);

    perUid.push({ uid, ...orgResult });
    if (orgResult.status === 'anomaly' && orgResult.reason) {
      anomalyErrors.push(`Employee ${uid}: ${orgResult.reason}`);
    }
  }

  const hasAnomaly = peopleAnomaly.hasAnomaly || perUid.some((p) => p.status === 'anomaly');
  if (peopleAnomaly.hasAnomaly) {
    anomalyErrors.push(...peopleAnomaly.errors);
    for (const detail of peopleAnomaly.details) {
      if (detail.role === 'maintainer' && !perUid.some(item => item.uid === detail.uid && item.reason === detail.reason)) {
        perUid.push({ uid: detail.uid, label: '', status: 'anomaly', reason: detail.reason });
      }
    }
  }
  const labels = Array.from(new Set(
    perUid
      .filter((p) => p.status === 'ok' && isValidMaintainerOrgLabel(p.label))
      .map((p) => p.label),
  ));

  return {
    maintainerOrg: hasAnomaly ? '' : labels.join(','),
    maintainerOrgId: null,
    maintainerDerivedRegionCode: regionCodes.join(','),
    maintainerDerivedRegionName: regionNames.join(' / '),
    maintainerMilitaryBranchCode: branchCodes.join(','),
    maintainerMilitaryBranchName: branchNames.join(' / '),
    maintainerSecondaryOrgCode: secOrgCodes.join(','),
    maintainerSecondaryOrgName: secOrgNames.join(' / '),
    perUid, hasAnomaly, anomalyErrors,
  };
}

// ─── Unified people validation ───────────────────────────────────────────────────────

export interface ValidateOptions {
  maintainerRaw?: string;
  fillerRaw?: string;
  skipMdmApi?: boolean;
  orgCompanyCache?: Map<string, OrgCompany>;
  recordRegion?: string;
}

export async function validatePeopleScope(
  prisma: PrismaClient,
  session: SessionUser,
  maintainerUids: string[],
  fillerUids: string[],
  options?: ValidateOptions,
): Promise<{ valid: boolean; errors: string[] }> {
  const errors: string[] = [];
  const allUids = Array.from(new Set([...maintainerUids, ...fillerUids]));
  if (!allUids.length) {
    errors.push('Owner is required');
    return { valid: false, errors };
  }

  if (session.role === 'LOCAL') {
    const selfId = session.id;
    if (!maintainerUids.includes(selfId) && !fillerUids.includes(selfId)) {
      errors.push('Local users must add themselves as owner or filler');
    }
  }

  return { valid: errors.length === 0, errors };
}

// ─── Batch employee issue detection for the list page ─────────────────────────────────────────────

export interface RecordEmployeeStatus {
  status: 'ok' | 'anomaly';
  details: Array<{ uid: string; role: 'maintainer' | 'filler'; type: 'ok' | 'anomaly'; reason?: string }>;
}

export interface StoredDerivedFields {
  id: number;
  region: string;
  maintainer: string;
  filler: string;
  maintainerOrg: string;
  maintainerDerivedRegionCode: string;
  maintainerDerivedRegionName: string;
  maintainerMilitaryBranchCode: string;
  maintainerMilitaryBranchName: string;
  maintainerSecondaryOrgCode: string;
  maintainerSecondaryOrgName: string;
}

export async function batchCheckEmployeeStatus(
  prisma: PrismaClient,
  records: StoredDerivedFields[],
): Promise<Map<number, RecordEmployeeStatus>> {
  const resultMap = new Map<number, RecordEmployeeStatus>();
  if (!records.length) return resultMap;

  const allUids = new Set<string>();
  for (const r of records) {
    for (const uid of r.maintainer.split(',').filter(Boolean)) allUids.add(uid);
    for (const uid of r.filler.split(',').filter(Boolean)) allUids.add(uid);
  }

  const empMap = await lookupEmployeesOrg(prisma, Array.from(allUids));

  for (const record of records) {
    const maintainerUids = record.maintainer.split(',').filter(Boolean);
    const fillerUids = record.filler.split(',').filter(Boolean);
    const details: RecordEmployeeStatus['details'] = [];
    let hasAnomaly = false;

    // Split stored derived fields by UID order (fallback for employees with no User row)
    const storedBranchCodes = record.maintainerMilitaryBranchCode.split(',');
    const storedBranchNames = record.maintainerMilitaryBranchName.split(' / ');
    const storedSecOrgCodes = record.maintainerSecondaryOrgCode.split(',');
    const storedSecOrgNames = record.maintainerSecondaryOrgName.split(' / ');
    const storedRegionCodes = record.maintainerDerivedRegionCode.split(',');
    const storedRegionNames = record.maintainerDerivedRegionName.split(' / ');
    const canSplitStored = storedBranchCodes.length === maintainerUids.length;

    for (let i = 0; i < maintainerUids.length; i++) {
      const uid = maintainerUids[i];
      let emp = empMap.get(uid);

      // Employees with no User row: fall back to stored derived fields (trust existing data)
      if ((!emp || !emp.exists) && record.maintainerMilitaryBranchName && canSplitStored) {
        emp = {
          exists: true, isActive: true,
          region: storedRegionNames[i] || '',
          organization: '', company: '',
          rawOrganizationName: '', rawCompanyName: '', rawDepartmentName: '',
          militaryBranchCode: storedBranchCodes[i] || '',
          militaryBranchName: storedBranchNames[i] || '',
          secondaryOrgCode: storedSecOrgCodes[i] || '',
          secondaryOrgName: storedSecOrgNames[i] || '',
          derivedRegionCode: storedRegionCodes[i] || '',
          derivedRegionName: storedRegionNames[i] || '',
        };
      }

      const reason = getEmployeeAnomalyReason(uid, emp, record.region);
      if (reason) {
        details.push({ uid, role: 'maintainer', type: 'anomaly', reason });
        hasAnomaly = true;
      } else {
        details.push({ uid, role: 'maintainer', type: 'ok' });
      }
    }

    for (const uid of fillerUids) {
      const emp = empMap.get(uid);
      const reason = getEmployeeAnomalyReason(uid, emp, record.region);
      if (reason) {
        details.push({ uid, role: 'filler', type: 'anomaly', reason });
        hasAnomaly = true;
      } else {
        details.push({ uid, role: 'filler', type: 'ok' });
      }
    }

    const status: RecordEmployeeStatus['status'] = hasAnomaly ? 'anomaly' : 'ok';
    resultMap.set(record.id, { status, details });
  }

  return resultMap;
}

// ─── ownerOrgId resolution: look up OrgDict by the maintainerOrg label + region OrgDict ────────────────

export async function resolveOwnerOrgId(
  prisma: PrismaClient,
  region: string,
  maintainerOrg: string,
): Promise<number | null> {
  if (!region || !maintainerOrg) return null;
  const label = maintainerOrg.split(',')[0].trim();
  if (!label) return null;
  const org = await prisma.orgDict.findFirst({
    where: { region, orgName: label, isActive: true },
    select: { id: true },
  });
  return org?.id ?? null;
}

// ─── LOCAL Region derivation when a LOCAL account is created ──────────────────────────────────────────

export async function deriveRegionFromOrg(
  prisma: PrismaClient,
  organizationCode: string,
): Promise<{ region: string; regionCode: string } | null> {
  if (!organizationCode) return null;
  const mapping = await prisma.orgRegionMapping.findFirst({
    where: { code: organizationCode, isActive: true },
    select: { region: true, regionCode: true },
  });
  return mapping || null;
}
