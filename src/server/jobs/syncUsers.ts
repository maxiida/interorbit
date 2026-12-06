import type { PrismaClient } from '@prisma/client';
import { fetchMdmEmployeeByCode } from '@/lib/mdm';
import { ensureInactiveUsersFromRaw } from '@/lib/ensureInactiveUsers';
import { reevaluateRelationStatus, checkDuplicateRelation, normalizeRelationStatus } from '@/lib/relationStatus';
import { isResigned as checkResignedStatus } from '@/lib/employeeStatus';
import { emptyStats, type JobStats } from './types';
import { nowLocal } from '@/lib/appTime';

const RESIGNED_STATUSES = new Set(['Resigned', 'Left Company', 'Retired', 'Disabled', 'Deactivated']);

/** Exact match of one employee ID in a comma-separated ID list, so contains does not match "123" to "1234" */
function matchUidInCsvField(field: 'maintainer' | 'filler', uid: string) {
  return [
    { [field]: uid },
    { [field]: { startsWith: `${uid},` } },
    { [field]: { endsWith: `,${uid}` } },
    { [field]: { contains: `,${uid},` } },
  ];
}

async function reevaluateRecordsForUser(prisma: PrismaClient, uid: string): Promise<number> {
  const records = await prisma.prmRecord.findMany({
    where: {
      isDeleted: false,
      OR: [
        ...matchUidInCsvField('maintainer', uid),
        ...matchUidInCsvField('filler', uid),
      ],
    },
    select: {
      id: true, stakeholderType: true, maintainer: true, filler: true,
      region: true, city: true, orgName: true, department: true,
      contactTitle: true, contactName: true, contactInfo: true, priority: true,
      relationStatus: true,
    },
  });

  let updated = 0;
  for (const rec of records) {
    // Omitting isDuplicate would make this job reset "duplicate" relationships to NORMAL every night,
    // the opposite of what the write path decides, so statuses would flip back and forth daily.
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

    // Normalize before comparing: the database may hold a legacy label, which never equals the English constant,
    // so the same records would get a pointless UPDATE every night.
    if (newStatus !== normalizeRelationStatus(rec.relationStatus)) {
      await prisma.prmRecord.update({ where: { id: rec.id }, data: { relationStatus: newStatus } });
      updated++;
    }
  }
  return updated;
}

async function reevaluateRecordsForUsers(
  prisma: PrismaClient,
  uids: string[],
  stats: JobStats,
): Promise<number> {
  let total = 0;
  for (const uid of uids) {
    try {
      const count = await reevaluateRecordsForUser(prisma, uid);
      total += count;
      if (count > 0) {
        console.log(`[syncUsers] UID=${uid} updated status of ${count} linked records`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      stats.warnings.push(`UID=${uid} relationship status re-evaluation failed: ${msg}`);
      console.warn(`[syncUsers] UID=${uid} relationship status re-evaluation failed: ${msg}`);
    }
  }
  return total;
}

export async function syncLocalUsersFromMdm(prisma: PrismaClient): Promise<JobStats> {
  const stats = emptyStats();

  // Remember the UIDs already known to have left before syncing, to detect "newly found departures"
  const previouslyResigned = new Set(
    (await prisma.user.findMany({
      where: { role: 'LOCAL', isActive: false },
      select: { id: true },
    })).map((u) => u.id),
  );

  const localUsers = await prisma.user.findMany({
    where: { role: 'LOCAL' },
    select: { id: true, displayName: true },
  });
  const totalChecked = localUsers.length;
  const disabledNames: string[] = [];
  const newlyResignedUids: string[] = [];

  for (const u of localUsers) {
    try {
      const mdm = await fetchMdmEmployeeByCode(u.id);

      if (!mdm) {
        stats.skippedCount++;
        stats.warnings.push(`UID=${u.id} MDM not found, skipped`);
        continue;
      }

      const statusName = mdm.employeeStatusName ?? '';
      const resigned = RESIGNED_STATUSES.has(statusName.trim());

      const profileData = {
        positionName: mdm.positionName || undefined,
        dutyName: mdm.dutyName || undefined,
        employeeStatusName: statusName || undefined,
        leaderName: mdm.leaderName || undefined,
        mobilePhone: mdm.mobilePhone || undefined,
        imUserId: mdm.imUserId || undefined,
        isOrganLeader: mdm.isOrganLeader ?? false,
        avatar: mdm.avatar || undefined,
        sapEmployeeNumber: mdm.sapEmployeeNumber || undefined,
        adDomainAccount: mdm.adDomainAccount || undefined,
        mdmSyncedAt: nowLocal(),
      };

      if (resigned) {
        stats.disabledCount++;
        disabledNames.push(`${u.displayName} (${statusName})`);
        console.log(`[syncUsers] UID=${u.id} (${u.displayName}) status="${statusName}" → isActive=false`);
        await prisma.user.update({ where: { id: u.id }, data: { ...profileData, isActive: false } });
        if (!previouslyResigned.has(u.id)) {
          newlyResignedUids.push(u.id);
        }
      } else {
        await prisma.user.update({ where: { id: u.id }, data: profileData });
      }
      stats.updatedCount++;
    } catch (err) {
      stats.failedCount++;
      const msg = err instanceof Error ? err.message : String(err);
      stats.warnings.push(`UID=${u.id} sync failed: ${msg}`);
      console.warn(`[syncUsers] UID=${u.id} failed: ${msg}`);
    }
  }

  // newly found departures → re-evaluate the linked records' relationStatus
  let relationStatusUpdated = 0;
  if (newlyResignedUids.length > 0) {
    console.log(`[syncUsers] Found ${newlyResignedUids.length} newly departed employees; re-evaluating linked relationship statuses`);
    relationStatusUpdated += await reevaluateRecordsForUsers(prisma, newlyResignedUids, stats);
  }

  // scan for "orphan employee IDs" referenced in PrmRecord but missing from User, and try to backfill them
  let orphanFixed = 0;
  const orphanResignedUids: string[] = [];
  try {
    const allRecords = await prisma.prmRecord.findMany({
      where: { isDeleted: false },
      select: { maintainer: true, filler: true },
    });
    const allUids = new Set<string>();
    for (const r of allRecords) {
      for (const field of [r.maintainer, r.filler]) {
        if (!field) continue;
        field.split(',').forEach((s) => {
          const uid = s.trim();
          if (uid) allUids.add(uid);
        });
      }
    }

    if (allUids.size > 0) {
      const existingUsers = await prisma.user.findMany({
        where: { id: { in: Array.from(allUids) } },
        select: { id: true },
      });
      const existingIds = new Set(existingUsers.map((u) => u.id));
      const orphanUids = Array.from(allUids).filter((uid) => !existingIds.has(uid));

      if (orphanUids.length > 0) {
        console.log(`[syncUsers] Found ${orphanUids.length} orphan employee IDs; trying to backfill from MDM`);
        await ensureInactiveUsersFromRaw(prisma, orphanUids.join(',')).catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          stats.warnings.push(`Orphan ID backfill partly failed: ${msg}`);
        });

        // See which orphans were written and which of them have left
        const newUsers = await prisma.user.findMany({
          where: { id: { in: orphanUids } },
          select: { id: true, employeeStatusName: true },
        });
        orphanFixed = newUsers.length;
        if (orphanFixed > 0) {
          console.log(`[syncUsers] Backfilled ${orphanFixed} orphan ID users`);
        }

        // Newly backfilled users who have left also need their linked records re-evaluated right away
        for (const u of newUsers) {
          if (checkResignedStatus({ employeeStatusName: u.employeeStatusName })) {
            orphanResignedUids.push(u.id);
          }
        }
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    stats.warnings.push(`Orphan ID scan failed: ${msg}`);
    console.warn(`[syncUsers] Orphan ID scan failed: ${msg}`);
  }

  // Orphan IDs that have left also need their linked records re-evaluated
  if (orphanResignedUids.length > 0) {
    console.log(`[syncUsers] Among orphan IDs, ${orphanResignedUids.length} have left; re-evaluating linked relationship statuses`);
    relationStatusUpdated += await reevaluateRecordsForUsers(prisma, orphanResignedUids, stats);
  }

  const activeCount = await prisma.user.count({ where: { isActive: true } });

  stats.extra = {
    totalChecked,
    activeCount,
    disabledNames,
    relationStatusUpdated,
    orphanFixed,
    newlyResignedCount: newlyResignedUids.length,
    orphanResignedCount: orphanResignedUids.length,
  };

  return stats;
}
