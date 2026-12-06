/**
 * Directory (master data) integration slot.
 *
 * The app reads employees and organizations from an external directory
 * (HR system, MDM, LDAP, ...). Everything goes through one small interface so a
 * new backend only needs to implement `query`.
 *
 * Records use a flat key/value shape. The keys the app reads are listed in
 * `DIRECTORY_EMPLOYEE_FIELDS` / `DIRECTORY_ORGANIZATION_FIELDS`; an adapter maps
 * its own schema onto them.
 */

/**
 * employee          – people
 * organization      – org units (tree)
 * orgRegionMapping  – which region each org unit belongs to (Code, Name, ZoneCode, ZoneName)
 */
export type DirectoryEntity = 'employee' | 'organization' | 'orgRegionMapping';

export interface DirectoryFilter {
  field: string;
  op: '=' | 'LIKE';
  value: string;
}

export interface DirectoryQuery {
  entity: DirectoryEntity;
  filters?: DirectoryFilter[];
  page?: number;
  pageSize?: number;
  /** Only rows updated on or after this date (YYYYMMDD). */
  updatedSince?: string;
  timeoutMs?: number;
  /** Suppress request logging (batch jobs). */
  silent?: boolean;
}

export type DirectoryRecord = Record<string, unknown>;

export interface DirectoryPage {
  rows: DirectoryRecord[];
  totalCount: number;
}

export interface DirectoryProvider {
  id: string;
  label: string;
  isConfigured(entity?: DirectoryEntity): boolean;
  query(query: DirectoryQuery): Promise<DirectoryPage>;
}

/** Employee fields the app reads (all optional strings unless noted). */
export const DIRECTORY_EMPLOYEE_FIELDS = [
  'Code', 'SAPEmployeeNumber', 'ADDomainAccount', 'Name', 'CompanyEmail',
  'Organization', 'OrganizationName', 'Company', 'CompanyName',
  'Department', 'DepartmentName', 'PositionName', 'DutyName', 'Avatar',
  'EmployeeStatusName', 'LeaderName', 'MobilePhone', 'IMUserID', 'IS_ORGAN_LEADER',
] as const;

/** Organization fields the app reads; see src/lib/mdmOrganizations.ts. */
export const DIRECTORY_ORGANIZATION_FIELDS = [
  'Code', 'Name', 'Abbreviation', 'SuperiorOrganization', 'SuperiorOrganizationName',
  'OrganizationalLevel', 'OrganizationalLevelName', 'OrgPath', 'OrgPathCode',
  'CityName', 'ProvinceName', 'Status', 'UpdateDate',
] as const;
