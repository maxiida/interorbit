import type { PrismaClient } from '@prisma/client';
import { getRegionNameVariants } from '@/lib/constants';
import { deriveRecordOrganizations, type EmployeeOrgInfo } from '@/lib/orgDerivation';
import { checkDuplicateRelation, normalizeRelationStatus, reevaluateRelationStatus } from '@/lib/relationStatus';

// Record transfer: hand every live relationship one person owns or filled in to someone else.
// Owners and fillers are comma-separated employee ID lists (MaintainerID / FillerID), so the ID is
// swapped as a whole list item, never as a substring ("123" must not touch "1234").

function splitUids(value: string | null | undefined): string[] {
  return String(value || '').split(',').map((uid) => uid.trim()).filter(Boolean);
}

/** Swap `from` for `to` in a UID list, keeping order and dropping the duplicate if `to` was already there. */
function replaceUid(uids: string[], from: string, to: string): string[] {
  const out: string[] = [];
  for (const uid of uids) {
    const next = uid === from ? to : uid;
    if (!out.includes(next)) out.push(next);
  }
  return out;
}

/**
 * Move every non-deleted relationship where `fromUserId` is an owner or filler over to `toUserId`.
 * `region` limits the transfer to one region (any spelling of its name); leave it out for all regions.
 * The owner's derived org fields and relationStatus are recomputed, since both depend on who the owners are.
 * Returns how many relationships changed.
 */
export async function transferRelationships(
  prisma: PrismaClient,
  fromUserId: string,
  toUserId: string,
  region?: string,
): Promise<number> {
  const from = fromUserId.trim();
  const to = toUserId.trim();
  if (!from || !to || from === to) return 0;

  const regionValues = region ? getRegionNameVariants(region) : [];
  if (region && regionValues.length === 0) return 0;

  // `contains` narrows the scan; the exact list-item match happens below.
  const candidates = await prisma.prmRecord.findMany({
    where: {
      isDeleted: false,
      ...(regionValues.length ? { region: { in: regionValues } } : {}),
      OR: [{ maintainer: { contains: from } }, { filler: { contains: from } }],
    },
    select: { id: true, maintainer: true, filler: true, region: true },
  });

  const employeeCache = new Map<string, EmployeeOrgInfo>();
  const changedIds: number[] = [];

  for (const record of candidates) {
    const maintainers = splitUids(record.maintainer);
    const fillers = splitUids(record.filler);
    const ownsIt = maintainers.includes(from);
    const filledIt = fillers.includes(from);
    if (!ownsIt && !filledIt) continue;

    const nextMaintainers = ownsIt ? replaceUid(maintainers, from, to) : maintainers;
    const nextFillers = filledIt ? replaceUid(fillers, from, to) : fillers;
    const data: Record<string, unknown> = {
      maintainer: nextMaintainers.join(','),
      filler: nextFillers.join(','),
    };

    if (ownsIt) {
      const derived = await deriveRecordOrganizations(prisma, nextMaintainers, employeeCache, {
        fillerUids: nextFillers,
        recordRegion: record.region,
      });
      Object.assign(data, {
        maintainerOrg: derived.maintainerOrg,
        maintainerOrgId: null,
        maintainerDerivedRegionCode: derived.maintainerDerivedRegionCode,
        maintainerDerivedRegionName: derived.maintainerDerivedRegionName,
        maintainerMilitaryBranchCode: derived.maintainerMilitaryBranchCode,
        maintainerMilitaryBranchName: derived.maintainerMilitaryBranchName,
        maintainerSecondaryOrgCode: derived.maintainerSecondaryOrgCode,
        maintainerSecondaryOrgName: derived.maintainerSecondaryOrgName,
      });
    }

    await prisma.prmRecord.update({ where: { id: record.id }, data });
    changedIds.push(record.id);
  }

  // New owners change the basis for "Owner Inactive"; nothing else corrects it later.
  await refreshRelationStatus(prisma, changedIds);
  return changedIds.length;
}

/** Recompute relationStatus record by record, writing only when it actually changes. */
async function refreshRelationStatus(prisma: PrismaClient, recordIds: number[]): Promise<void> {
  for (const recordId of recordIds) {
    try {
      const rec = await prisma.prmRecord.findUnique({
        where: { id: recordId },
        select: {
          id: true, stakeholderType: true, maintainer: true, filler: true,
          region: true, city: true, orgName: true, department: true,
          contactTitle: true, contactName: true, contactInfo: true, priority: true,
          relationStatus: true,
        },
      });
      if (!rec) continue;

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

      if (newStatus !== normalizeRelationStatus(rec.relationStatus)) {
        await prisma.prmRecord.update({ where: { id: rec.id }, data: { relationStatus: newStatus } });
      }
    } catch (error) {
      // One failed recompute must not undo a transfer that already happened.
      console.error(`Failed to recompute relationStatus after transfer recordId=${recordId}:`, error);
    }
  }
}
