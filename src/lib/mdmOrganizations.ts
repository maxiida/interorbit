import prisma from '@/lib/prisma';
import { nowLocal, parseLocalDate } from '@/lib/appTime';
import { getDirectoryProvider } from '@/server/directory';

const DEFAULT_UPDATE_DATE = '20180101';
const DEFAULT_PAGE_SIZE = 1000;

interface MdmOrganizationRow {
  [key: string]: unknown;
}

interface SyncFailure {
  code: string;
  reason: string;
}

interface OrganizationSyncRecord {
  code: string;
  name: string;
  abbreviation: string;
  superiorOrganization: string;
  superiorOrganizationName: string;
  organizationalLevel: string;
  organizationalLevelName: string;
  orgLevel: number | null;
  organizationalType: string;
  organizationalTypeName: string;
  organizationCatagoryCode: string;
  organizationCatagoryName: string;
  formats: string;
  formatsName: string;
  serviceLine: string;
  serviceLineName: string;
  productLineCode: string;
  productLineName: string;
  administrativeCity: string;
  cityCode: string;
  cityName: string;
  provinceCode: string;
  provinceName: string;
  orgPath: string;
  orgPathCode: string;
  projectCode: string;
  projectName: string;
  rmCompany: string;
  rmCompanyName: string;
  status: string;
  departmentStatus: string;
  createDate: Date | null;
  updateDate: Date | null;
  organizationBeginDate: string;
  organizationEndDate: string;
  mdmId: number | null;
  sapId: string;
  ztCode: string;
  isActive: boolean;
}

export interface MdmOrganizationSyncResult {
  updateDate: string;
  totalFetched: number;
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

function parseDateField(value: unknown): Date | null {
  const text = String(value ?? '').trim();
  if (!text) return null;

  return parseLocalDate(text.replace(' ', 'T'));
}

function parseIntegerField(value: unknown): number | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;

  const number = Number(text);
  if (!Number.isFinite(number)) return null;
  return Math.trunc(number);
}

async function fetchMdmOrganizationPage(pageIndex: number, pageSize: number, updateDate: string) {
  const provider = getDirectoryProvider();
  if (!provider.isConfigured('organization')) {
    throw new Error('Org sync is not configured: connect a directory service (see src/server/directory)');
  }
  const page = await provider.query({
    entity: 'organization',
    page: pageIndex,
    pageSize,
    updatedSince: updateDate,
    timeoutMs: 15000,
  });
  return { totalCount: page.totalCount, rows: page.rows as MdmOrganizationRow[] };
}

async function fetchAllMdmOrganizations(updateDate: string, pageSize = DEFAULT_PAGE_SIZE) {
  const rows: MdmOrganizationRow[] = [];
  let pageIndex = 1;
  let totalCount = 0;

  while (true) {
    const page = await fetchMdmOrganizationPage(pageIndex, pageSize, updateDate);
    if (pageIndex === 1) totalCount = page.totalCount;
    rows.push(...page.rows);

    if (page.rows.length < pageSize) break;
    if (totalCount > 0 && rows.length >= totalCount) break;
    pageIndex += 1;
  }

  return rows;
}

function buildSyncRecords(rows: MdmOrganizationRow[]) {
  const failures: SyncFailure[] = [];
  const recordsByCode = new Map<string, OrganizationSyncRecord>();

  for (const row of rows) {
    const code = getStringField(row, 'Code');
    if (!code) {
      failures.push({ code: '', reason: 'Source data is missing Code' });
      continue;
    }

    const name = getStringField(row, 'Name');
    if (!name) {
      failures.push({ code, reason: 'Source data is missing the org name' });
      continue;
    }

    recordsByCode.set(code, {
      code,
      name,
      abbreviation: getStringField(row, 'Abbreviation'),
      superiorOrganization: getStringField(row, 'SuperiorOrganization'),
      superiorOrganizationName: getStringField(row, 'SuperiorOrganizationName'),
      organizationalLevel: getStringField(row, 'OrganizationalLevel'),
      organizationalLevelName: getStringField(row, 'OrganizationalLevelName'),
      orgLevel: parseIntegerField(row.OrgLevel),
      organizationalType: getStringField(row, 'OrganizationalType'),
      organizationalTypeName: getStringField(row, 'OrganizationalTypeName'),
      organizationCatagoryCode: getStringField(row, 'OrganizationCatagoryCode'),
      organizationCatagoryName: getStringField(row, 'OrganizationCatagoryName'),
      formats: getStringField(row, 'Formats'),
      formatsName: getStringField(row, 'FormatsName'),
      serviceLine: getStringField(row, 'ServiceLine'),
      serviceLineName: getStringField(row, 'ServiceLineName'),
      productLineCode: getStringField(row, 'ProductLineCode'),
      productLineName: getStringField(row, 'ProductLineName'),
      administrativeCity: getStringField(row, 'AdministrativeCity'),
      cityCode: getStringField(row, 'CityCode'),
      cityName: getStringField(row, 'CityName'),
      provinceCode: getStringField(row, 'ProvinceCode'),
      provinceName: getStringField(row, 'ProvinceName'),
      orgPath: getStringField(row, 'OrgPath'),
      orgPathCode: getStringField(row, 'OrgPathCode'),
      projectCode: getStringField(row, 'ProjectCode'),
      projectName: getStringField(row, 'ProjectName'),
      rmCompany: getStringField(row, 'RMCompany'),
      rmCompanyName: getStringField(row, 'RMCompanyName'),
      status: getStringField(row, 'Status'),
      departmentStatus: getStringField(row, 'DepartmentStatus'),
      createDate: parseDateField(row.CreateDate),
      updateDate: parseDateField(row.UpdateDate),
      organizationBeginDate: getStringField(row, 'OrganizationBeginDate'),
      organizationEndDate: getStringField(row, 'OrganizationEndDate'),
      mdmId: parseIntegerField(row.MDMId),
      sapId: getStringField(row, 'SAPID'),
      ztCode: getStringField(row, 'ZTCode'),
      isActive: getStringField(row, 'Status') === '1',
    });
  }

  return {
    failures,
    records: Array.from(recordsByCode.values()),
  };
}

function organizationChanged(
  existing: {
    name: string;
    abbreviation: string;
    superiorOrganization: string;
    superiorOrganizationName: string;
    organizationalLevel: string;
    organizationalLevelName: string;
    orgLevel: number | null;
    organizationalType: string;
    organizationalTypeName: string;
    organizationCatagoryCode: string;
    organizationCatagoryName: string;
    formats: string;
    formatsName: string;
    serviceLine: string;
    serviceLineName: string;
    productLineCode: string;
    productLineName: string;
    administrativeCity: string;
    cityCode: string;
    cityName: string;
    provinceCode: string;
    provinceName: string;
    orgPath: string;
    orgPathCode: string;
    projectCode: string;
    projectName: string;
    rmCompany: string;
    rmCompanyName: string;
    status: string;
    departmentStatus: string;
    createDate: Date | null;
    updateDate: Date | null;
    organizationBeginDate: string;
    organizationEndDate: string;
    mdmId: number | null;
    sapId: string;
    ztCode: string;
    isActive: boolean;
  },
  record: OrganizationSyncRecord,
) {
  return existing.name !== record.name
    || existing.abbreviation !== record.abbreviation
    || existing.superiorOrganization !== record.superiorOrganization
    || existing.superiorOrganizationName !== record.superiorOrganizationName
    || existing.organizationalLevel !== record.organizationalLevel
    || existing.organizationalLevelName !== record.organizationalLevelName
    || existing.orgLevel !== record.orgLevel
    || existing.organizationalType !== record.organizationalType
    || existing.organizationalTypeName !== record.organizationalTypeName
    || existing.organizationCatagoryCode !== record.organizationCatagoryCode
    || existing.organizationCatagoryName !== record.organizationCatagoryName
    || existing.formats !== record.formats
    || existing.formatsName !== record.formatsName
    || existing.serviceLine !== record.serviceLine
    || existing.serviceLineName !== record.serviceLineName
    || existing.productLineCode !== record.productLineCode
    || existing.productLineName !== record.productLineName
    || existing.administrativeCity !== record.administrativeCity
    || existing.cityCode !== record.cityCode
    || existing.cityName !== record.cityName
    || existing.provinceCode !== record.provinceCode
    || existing.provinceName !== record.provinceName
    || existing.orgPath !== record.orgPath
    || existing.orgPathCode !== record.orgPathCode
    || existing.projectCode !== record.projectCode
    || existing.projectName !== record.projectName
    || existing.rmCompany !== record.rmCompany
    || existing.rmCompanyName !== record.rmCompanyName
    || existing.status !== record.status
    || existing.departmentStatus !== record.departmentStatus
    || existing.createDate?.getTime() !== record.createDate?.getTime()
    || existing.updateDate?.getTime() !== record.updateDate?.getTime()
    || existing.organizationBeginDate !== record.organizationBeginDate
    || existing.organizationEndDate !== record.organizationEndDate
    || existing.mdmId !== record.mdmId
    || existing.sapId !== record.sapId
    || existing.ztCode !== record.ztCode
    || existing.isActive !== record.isActive;
}

async function runInBatches<T>(items: T[], worker: (item: T) => Promise<void>, batchSize = 20) {
  for (let index = 0; index < items.length; index += batchSize) {
    const chunk = items.slice(index, index + batchSize);
    await Promise.all(chunk.map(worker));
  }
}

export async function syncMdmOrganizations(updateDate = DEFAULT_UPDATE_DATE): Promise<MdmOrganizationSyncResult> {
  const normalizedUpdateDate = String(updateDate || DEFAULT_UPDATE_DATE).trim() || DEFAULT_UPDATE_DATE;
  const deactivateMissing = normalizedUpdateDate === DEFAULT_UPDATE_DATE;

  const rows = await fetchAllMdmOrganizations(normalizedUpdateDate);
  const { failures, records } = buildSyncRecords(rows);
  if (records.length === 0) {
    throw new Error(failures.length > 0 ? `Sync returned nothing, so the write was blocked. First error: ${failures[0].reason}` : 'Sync returned nothing, so the write was blocked');
  }

  const existingRows = await prisma.mdmOrganization.findMany({
    select: {
      code: true,
      name: true,
      abbreviation: true,
      superiorOrganization: true,
      superiorOrganizationName: true,
      organizationalLevel: true,
      organizationalLevelName: true,
      orgLevel: true,
      organizationalType: true,
      organizationalTypeName: true,
      organizationCatagoryCode: true,
      organizationCatagoryName: true,
      formats: true,
      formatsName: true,
      serviceLine: true,
      serviceLineName: true,
      productLineCode: true,
      productLineName: true,
      administrativeCity: true,
      cityCode: true,
      cityName: true,
      provinceCode: true,
      provinceName: true,
      orgPath: true,
      orgPathCode: true,
      projectCode: true,
      projectName: true,
      rmCompany: true,
      rmCompanyName: true,
      status: true,
      departmentStatus: true,
      createDate: true,
      updateDate: true,
      organizationBeginDate: true,
      organizationEndDate: true,
      mdmId: true,
      sapId: true,
      ztCode: true,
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
    const changed = !existing || organizationChanged(existing, record);

    await prisma.mdmOrganization.upsert({
      where: { code: record.code },
      create: {
        ...record,
        sourceSystem: 'MDM',
        lastSyncedAt: now,
        isActive: record.isActive,
      },
      update: {
        ...record,
        sourceSystem: 'MDM',
        lastSyncedAt: now,
        isActive: record.isActive,
      },
    });

    if (!existing) createdCount += 1;
    else if (changed) updatedCount += 1;
    else unchangedCount += 1;
  });

  let deactivatedCount = 0;
  if (deactivateMissing) {
    const result = await prisma.mdmOrganization.updateMany({
      where: {
        isActive: true,
        lastSyncedAt: { lt: now },
      },
      data: {
        isActive: false,
      },
    });
    deactivatedCount = result.count;
  }

  return {
    updateDate: normalizedUpdateDate,
    totalFetched: rows.length,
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
