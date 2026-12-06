import type { MdmMemberResult } from '@/components/MemberSearchDropdown';
import { normalizeKeyword, sortEmployeeSearchResults } from '@/lib/employeeSearch';
import { sameEmployeeCode } from '@/lib/employeeCode';
import { getDirectoryProvider, isDirectoryConfigured, type DirectoryFilter } from '@/server/directory';

// Employee lookups go through the directory slot (src/server/directory).

interface MdmRawEmployee {
  Code?: string;
  SAPEmployeeNumber?: string;
  ADDomainAccount?: string;
  Name?: string;
  CompanyEmail?: string;
  OrganizationName?: string;
  CompanyName?: string;
  PositionName?: string;
  PositionShortName?: string;
  DutyName?: string;
  Avatar?: string;
  EmployeeStatusName?: string;
  LeaderName?: string;
  MobilePhone?: string;
  IMUserID?: string;
  IS_ORGAN_LEADER?: boolean | number | string;
  [key: string]: unknown;
}

function getStringField(item: MdmRawEmployee, key: string) {
  const exact = item[key];
  if (exact != null) return String(exact);
  const lowerKey = key.toLowerCase();
  const matchedKey = Object.keys(item).find((c) => c.toLowerCase() === lowerKey);
  const value = matchedKey ? item[matchedKey] : undefined;
  return value == null ? '' : String(value);
}

function getFirstStringField(item: MdmRawEmployee, keys: string[]) {
  for (const key of keys) {
    const value = getStringField(item, key);
    if (value) return value;
  }
  return '';
}

export function pickSafeFields(item: MdmRawEmployee): MdmMemberResult {
  const code = getStringField(item, 'Code');
  const sapEmployeeNumber = getStringField(item, 'SAPEmployeeNumber');
  return {
    id: code || sapEmployeeNumber,
    code,
    sapEmployeeNumber,
    adDomainAccount: getFirstStringField(item, ['ADDomainAccount', 'AdDomainAccount', 'adDomainAccount']),
    name: getStringField(item, 'Name'),
    companyEmail: getStringField(item, 'CompanyEmail'),
    organization: getStringField(item, 'Organization'),
    organizationName: getStringField(item, 'OrganizationName'),
    company: getStringField(item, 'Company'),
    companyName: getStringField(item, 'CompanyName'),
    positionName: getStringField(item, 'PositionName'),
    dutyName: getStringField(item, 'DutyName'),
    avatar: getStringField(item, 'Avatar'),
    employeeStatusName: getStringField(item, 'EmployeeStatusName'),
    leaderName: getStringField(item, 'LeaderName'),
    mobilePhone: getStringField(item, 'MobilePhone'),
    imUserId: getStringField(item, 'IMUserID'),
    isOrganLeader:
      item.IS_ORGAN_LEADER === true ||
      item.IS_ORGAN_LEADER === 1 ||
      item.IS_ORGAN_LEADER === 'true' ||
      item.IS_ORGAN_LEADER === '1',
  };
}

function buildSearchFilters(q: string): DirectoryFilter[] {
  if (q.includes('@')) return [{ field: 'CompanyEmail', op: 'LIKE', value: `%${q}%` }];
  if (/^\d+$/.test(q)) return [{ field: 'Code', op: 'LIKE', value: `%${q}%` }];
  return [{ field: 'Name', op: 'LIKE', value: `%${q}%` }];
}

async function queryEmployees(filters: DirectoryFilter[], options?: { silent?: boolean; pageSize?: number }): Promise<MdmRawEmployee[]> {
  const provider = getDirectoryProvider();
  if (!provider.isConfigured('employee')) return [];
  const page = await provider.query({
    entity: 'employee',
    filters,
    pageSize: options?.pageSize ?? 20,
    silent: options?.silent,
  });
  return page.rows as MdmRawEmployee[];
}

export async function searchMdmEmployee(
  q: string,
): Promise<MdmMemberResult[]> {
  const rawList = await queryEmployees(buildSearchFilters(q), { pageSize: 100 });
  return sortEmployeeSearchResults(rawList.map(pickSafeFields), normalizeKeyword(q));
}

// Look up a single MDM employee by exact employee ID (used by the backfill script)
export async function fetchMdmEmployeeByCode(code: string, options?: { silent?: boolean }): Promise<MdmMemberResult | null> {
  const exactRawList = await queryEmployees([{ field: 'Code', op: '=', value: code }], options);
  const matches = (e: MdmRawEmployee) =>
    sameEmployeeCode(getStringField(e, 'Code'), code)
    || sameEmployeeCode(getStringField(e, 'SAPEmployeeNumber'), code);

  const exactMatch = exactRawList.find(matches);
  if (exactMatch) return pickSafeFields(exactMatch);

  // The fallback LIKE query also returns people whose ID contains these digits; if the ID does not match, the person was not found,
  // and we must not fall back to the first row (that would attach the relationship to someone else).
  const fallbackRawList = await queryEmployees([{ field: 'Code', op: 'LIKE', value: `%${code}%` }], options);
  const fallbackMatch = fallbackRawList.find(matches);
  return fallbackMatch ? pickSafeFields(fallbackMatch) : null;
}

export function isMdmConfigured(): boolean {
  return isDirectoryConfigured('employee');
}
