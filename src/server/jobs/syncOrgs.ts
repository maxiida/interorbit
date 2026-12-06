import { syncMdmOrganizations } from '@/lib/mdmOrganizations';
import { syncOrgRegionMappings } from '@/lib/orgRegionMappings';
import { emptyStats, type JobStats } from './types';

export async function runSyncMdmOrganizations(updateDate: string): Promise<JobStats> {
  const result = await syncMdmOrganizations(updateDate);
  return {
    ...emptyStats(),
    createdCount: result.createdCount,
    updatedCount: result.updatedCount,
    skippedCount: result.unchangedCount,
    failedCount: result.failedCount,
    disabledCount: result.deactivatedCount,
    warnings: result.failures.slice(0, 50).map((f) => `Code=${f.code}: ${f.reason}`),
    extra: {
      totalFetched: result.totalFetched,
      processedCount: result.processedCount,
      unchangedCount: result.unchangedCount,
      deactivatedCount: result.deactivatedCount,
    },
  };
}

export async function runSyncOrgRegionMappings(updateDate: string): Promise<JobStats> {
  const result = await syncOrgRegionMappings(updateDate);
  return {
    ...emptyStats(),
    createdCount: result.createdCount,
    updatedCount: result.updatedCount,
    skippedCount: result.unchangedCount,
    failedCount: result.failedCount,
    disabledCount: result.deactivatedCount,
    warnings: result.failures.slice(0, 50).map((f) => `Code=${f.code}: ${f.reason}`),
    extra: {
      totalOrganizationsFetched: result.totalOrganizationsFetched,
      totalMappingsFetched: result.totalMappingsFetched,
      processedCount: result.processedCount,
      unchangedCount: result.unchangedCount,
      deactivatedCount: result.deactivatedCount,
    },
  };
}
