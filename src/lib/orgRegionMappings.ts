import prisma from '@/lib/prisma';
import { normalizeRegionName } from '@/lib/constants';
import { nowLocal, parseLocalDate } from '@/lib/appTime';
import { getDirectoryProvider, type DirectoryEntity } from '@/server/directory';

const DEFAULT_UPDATE_DATE = '20180101';
const DEFAULT_PAGE_SIZE = 1000;

interface MdmOrganizationRow {
  Code?: unknown;
  Name?: unknown;
  UpdateDate?: unknown;
  [key: string]: unknown;
}

interface MdmOrgMappingRow {
  Code?: unknown;
  Name?: unknown;
  ZoneCode?: unknown;
  ZoneName?: unknown;
  UpdateDate?: unknown;
  [key: string]: unknown;
}

interface SyncFailure {
  code: string;
  reason: string;
}

interface SyncRecord {
  code: string;
  orgName: string;
  regionCode: string;
  region: string;
  sourceUpdatedAt: Date | null;
}

export interface OrgRegionMappingSyncResult {
  updateDate: string;
  totalOrganizationsFetched: number;
  totalMappingsFetched: number;
  processedCount: number;
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  deactivatedCount: number;
  failedCount: number;
  deactivateMissing: boolean;
  failures: SyncFailure[];
}

function getStringField(item: Record<string, unknown>, key: string) {
  const exact = item[key];
  if (exact != null) return String(exact).trim();

  const lowerKey = key.toLowerCase();
  const matchedKey = Object.keys(item).find((candidate) => candidate.toLowerCase() === lowerKey);
  const value = matchedKey ? item[matchedKey] : undefined;
  return value == null ? '' : String(value).trim();
}

function parseMdmDate(value: unknown): Date | null {
  const text = String(value ?? '').trim();
  if (!text) return null;

  return parseLocalDate(text.replace(' ', 'T'));
}

function normalizeMappingRegion(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  return normalizeRegionName(trimmed);
}

async function fetchMdmPage<T extends Record<string, unknown>>({
  entity,
  pageIndex,
  pageSize,
  updateDate,
}: {
  entity: DirectoryEntity;
  pageIndex: number;
  pageSize: number;
  updateDate: string;
}) {
  const provider = getDirectoryProvider();
  if (!provider.isConfigured(entity)) {
    throw new Error('Org mapping sync is not configured: connect a directory service (see src/server/directory)');
  }
  const page = await provider.query({ entity, page: pageIndex, pageSize, updatedSince: updateDate, timeoutMs: 15000 });
  return { totalCount: page.totalCount, rows: page.rows as T[] };
}

async function fetchAllPages<T extends Record<string, unknown>>({
  entity,
  updateDate,
  pageSize = DEFAULT_PAGE_SIZE,
}: {
  entity: DirectoryEntity;
  updateDate: string;
  pageSize?: number;
}) {
  const rows: T[] = [];
  let pageIndex = 1;
  let totalCount = 0;

  while (true) {
    const page = await fetchMdmPage<T>({ entity, pageIndex, pageSize, updateDate });
    if (pageIndex === 1) totalCount = page.totalCount;
    rows.push(...page.rows);

    if (page.rows.length < pageSize) break;
    if (totalCount > 0 && rows.length >= totalCount) break;
    pageIndex += 1;
  }

  return rows;
}

function buildOrganizationNameMap(rows: MdmOrganizationRow[]) {
  const nameByCode = new Map<string, string>();

  for (const row of rows) {
    const code = getStringField(row, 'Code');
    const name = getStringField(row, 'Name');
    if (!code || !name || nameByCode.has(code)) continue;
    nameByCode.set(code, name);
  }

  return nameByCode;
}

function buildSyncRecords(
  mappingRows: MdmOrgMappingRow[],
  organizationNameByCode: Map<string, string>,
) {
  const failures: SyncFailure[] = [];
  const recordsByCode = new Map<string, SyncRecord>();

  for (const row of mappingRows) {
    const code = getStringField(row, 'Code');
    if (!code) {
      failures.push({ code: '', reason: 'Source data is missing Code' });
      continue;
    }

    const orgName = getStringField(row, 'Name') || organizationNameByCode.get(code) || '';
    if (!orgName) {
      failures.push({ code, reason: 'No org name matched in the org data' });
      continue;
    }

    const regionCode = getStringField(row, 'ZoneCode');
    if (!regionCode) {
      failures.push({ code, reason: 'Source data is missing a valid region code' });
      continue;
    }

    const region = normalizeMappingRegion(getStringField(row, 'ZoneName'));
    if (!region) {
      failures.push({ code, reason: 'Source data is missing a valid region name' });
      continue;
    }

    recordsByCode.set(code, {
      code,
      orgName,
      regionCode,
      region,
      sourceUpdatedAt: parseMdmDate(row.UpdateDate),
    });
  }

  return {
    failures,
    records: Array.from(recordsByCode.values()),
  };
}

async function runInBatches<T>(items: T[], worker: (item: T) => Promise<void>, batchSize = 20) {
  for (let index = 0; index < items.length; index += batchSize) {
    const chunk = items.slice(index, index + batchSize);
    await Promise.all(chunk.map(worker));
  }
}

export async function syncOrgRegionMappings(updateDate = DEFAULT_UPDATE_DATE): Promise<OrgRegionMappingSyncResult> {
  const normalizedUpdateDate = String(updateDate || DEFAULT_UPDATE_DATE).trim() || DEFAULT_UPDATE_DATE;
  const deactivateMissing = normalizedUpdateDate === DEFAULT_UPDATE_DATE;

  // Mapping may be pulled incrementally, but resolving org names needs the full code -> name code -> name map, so the full org data is always pulled here.
  const [organizationRows, mappingRows] = await Promise.all([
    fetchAllPages<MdmOrganizationRow>({
      entity: 'organization',
      updateDate: DEFAULT_UPDATE_DATE,
    }),
    fetchAllPages<MdmOrgMappingRow>({
      entity: 'orgRegionMapping',
      updateDate: normalizedUpdateDate,
    }),
  ]);

  const organizationNameByCode = buildOrganizationNameMap(organizationRows);
  const { failures, records } = buildSyncRecords(mappingRows, organizationNameByCode);
  if (records.length === 0) {
    throw new Error(failures.length > 0 ? `Sync returned nothing, so the write was blocked. First error: ${failures[0].reason}` : 'Sync returned nothing, so the write was blocked');
  }

  const existingRows = await prisma.orgRegionMapping.findMany({
    select: {
      code: true,
      orgName: true,
      regionCode: true,
      region: true,
      sourceUpdatedAt: true,
      isActive: true,
    },
  });
  const existingByCode = new Map(existingRows.map((row) => [row.code, row]));
  const now = nowLocal();

  let createdCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;

  await runInBatches(records, async (record) => {
    const existing = existingByCode.get(record.code);
    const changed = !existing
      || existing.orgName !== record.orgName
      || existing.regionCode !== record.regionCode
      || existing.region !== record.region
      || existing.isActive !== true
      || existing.sourceUpdatedAt?.getTime() !== record.sourceUpdatedAt?.getTime();

    await prisma.orgRegionMapping.upsert({
      where: { code: record.code },
      create: {
        code: record.code,
        orgName: record.orgName,
        regionCode: record.regionCode,
        region: record.region,
        sourceSystem: 'MDM',
        sourceUpdatedAt: record.sourceUpdatedAt,
        lastSyncedAt: now,
        isActive: true,
      },
      update: {
        orgName: record.orgName,
        regionCode: record.regionCode,
        region: record.region,
        sourceSystem: 'MDM',
        sourceUpdatedAt: record.sourceUpdatedAt,
        lastSyncedAt: now,
        isActive: true,
      },
    });

    if (!existing) createdCount += 1;
    else if (changed) updatedCount += 1;
    else unchangedCount += 1;
  });

  let deactivatedCount = 0;
  if (deactivateMissing) {
    const activeCodes = records.map((record) => record.code);
    const result = await prisma.orgRegionMapping.updateMany({
      where: {
        isActive: true,
        code: { notIn: activeCodes },
      },
      data: {
        isActive: false,
        lastSyncedAt: now,
      },
    });
    deactivatedCount = result.count;
  }

  return {
    updateDate: normalizedUpdateDate,
    totalOrganizationsFetched: organizationRows.length,
    totalMappingsFetched: mappingRows.length,
    processedCount: records.length,
    createdCount,
    updatedCount,
    unchangedCount,
    deactivatedCount,
    failedCount: failures.length,
    deactivateMissing,
    failures: failures.slice(0, 50),
  };
}
