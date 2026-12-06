import type { PrismaClient } from '@prisma/client';
import { resolveOrgCompanyBatch, type OrgCompany } from './mdmEmployeeOrg';

export interface DerivedOrgFields {
  maintainerDerivedRegionCode: string;
  maintainerDerivedRegionName: string;
  maintainerMilitaryBranchCode: string;
  maintainerMilitaryBranchName: string;
  maintainerSecondaryOrgCode: string;
  maintainerSecondaryOrgName: string;
}

const EMPTY_DERIVED: DerivedOrgFields = {
  maintainerDerivedRegionCode: '',
  maintainerDerivedRegionName: '',
  maintainerMilitaryBranchCode: '',
  maintainerMilitaryBranchName: '',
  maintainerSecondaryOrgCode: '',
  maintainerSecondaryOrgName: '',
};

// Org-path codes whose business line sits one level deeper than usual, e.g.
// { level: 3, code: '<org code>', anchorLevel: 4 }. Empty by default.
const MILITARY_BRANCH_OVERRIDES: ReadonlyArray<{ level: number; code: string; anchorLevel: number }> = [];

function deriveMilitaryBranchAnchor(orgPathCode: string): string {
  if (!orgPathCode) return '';
  const levels = orgPathCode.split('-').filter(Boolean);
  if (levels.length < 3) return '';

  let anchorIdx = 2; // defaults to level 3 (index 2)
  for (const rule of MILITARY_BRANCH_OVERRIDES) {
    const levelIdx = rule.level - 1;
    if (levelIdx < levels.length && levels[levelIdx] === rule.code) {
      anchorIdx = rule.anchorLevel - 1;
    }
  }
  if (anchorIdx >= levels.length) return '';
  return levels[anchorIdx];
}

/**
 * Derive the owner's org fields.
 *
 * @param prisma        database client
 * @param maintainerRaw raw maintainer input (JSON array or employee ID string), may be undefined
 * @param uids          parsed employee ID string (comma-separated)
 * @param cache         uid per-uid cache shared across records (Excel import/backfill)
 */
export async function deriveMaintainerOrgFields(
  prisma: PrismaClient,
  maintainerRaw: string | undefined,
  uids: string,
  cache?: Map<string, OrgCompany>,
): Promise<DerivedOrgFields> {
  const uidList = uids.split(',').map((s) => s.trim()).filter(Boolean);
  if (!uidList.length) return EMPTY_DERIVED;

  // three-tier lookup for each UID's org/company
  const uidOrgMap = await resolveOrgCompanyBatch(prisma, uidList, {
    maintainerRaw,
    cache,
  });

  // collect all orgCodes and companyCodes
  const orgCodes: string[] = [];
  const companyCodes: string[] = [];
  for (const uid of uidList) {
    const oc = uidOrgMap.get(uid);
    if (oc?.organization) orgCodes.push(oc.organization);
    if (oc?.company) companyCodes.push(oc.company);
  }
  const uniqueOrgCodes = Array.from(new Set(orgCodes));
  const uniqueCompanyCodes = Array.from(new Set(companyCodes));
  const allMdmCodes = Array.from(new Set([...uniqueOrgCodes, ...uniqueCompanyCodes]));

  // look up the mapping table in bulk
  const [regionMappings, mdmOrgs] = await Promise.all([
    uniqueOrgCodes.length > 0
      ? prisma.orgRegionMapping.findMany({ where: { code: { in: uniqueOrgCodes }, isActive: true } })
      : Promise.resolve([]),
    allMdmCodes.length > 0
      ? prisma.mdmOrganization.findMany({
          where: { code: { in: allMdmCodes }, isActive: true },
        })
      : Promise.resolve([]),
  ]);
  const regionMap = new Map(regionMappings.map((m) => [m.code, m]));
  const mdmOrgMap = new Map(mdmOrgs.map((o) => [o.code, o]));

  // first derivation pass; collect business-unit anchor codes
  const anchorCodes: string[] = [];
  const perUidAnchors: string[] = [];
  for (const uid of uidList) {
    const oc = uidOrgMap.get(uid);
    const orgRecord = oc?.organization ? mdmOrgMap.get(oc.organization) : undefined;
    const anchor = orgRecord ? deriveMilitaryBranchAnchor(orgRecord.orgPathCode) : '';
    perUidAnchors.push(anchor);
    if (anchor && !mdmOrgMap.has(anchor)) anchorCodes.push(anchor);
  }

  // look up missing anchor codes
  if (anchorCodes.length > 0) {
    const uniqueAnchors = Array.from(new Set(anchorCodes));
    const extraOrgs = await prisma.mdmOrganization.findMany({
      where: { code: { in: uniqueAnchors }, isActive: true },
    });
    for (const o of extraOrgs) mdmOrgMap.set(o.code, o);
  }

  // derive 3 groups of fields in uid order
  const regionCodes: string[] = [];
  const regionNames: string[] = [];
  const branchCodes: string[] = [];
  const branchNames: string[] = [];
  const secOrgCodes: string[] = [];
  const secOrgNames: string[] = [];

  for (let i = 0; i < uidList.length; i++) {
    const oc = uidOrgMap.get(uidList[i]);

    const zm = oc?.organization ? regionMap.get(oc.organization) : undefined;
    regionCodes.push(zm?.regionCode || '');
    regionNames.push(zm?.region || '');

    const anchor = perUidAnchors[i];
    const anchorOrg = anchor ? mdmOrgMap.get(anchor) : undefined;
    branchCodes.push(anchor || '');
    branchNames.push(anchorOrg?.name || '');

    const compOrg = oc?.company ? mdmOrgMap.get(oc.company) : undefined;
    secOrgCodes.push(compOrg?.code || '');
    secOrgNames.push(compOrg ? (compOrg.abbreviation || compOrg.name) : '');
  }

  return {
    maintainerDerivedRegionCode: regionCodes.join(','),
    maintainerDerivedRegionName: regionNames.join(' / '),
    maintainerMilitaryBranchCode: branchCodes.join(','),
    maintainerMilitaryBranchName: branchNames.join(' / '),
    maintainerSecondaryOrgCode: secOrgCodes.join(','),
    maintainerSecondaryOrgName: secOrgNames.join(' / '),
  };
}
