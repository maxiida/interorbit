import { US_REGIONS } from '@/lib/geo/usStates';
// ============ Dropdown options ============

// The 15 US regions plus the special HQ relationship pool.
export const REGION_OPTIONS = [
  ...US_REGIONS.map((region) => region.name),
  'HQ',
];

export function normalizeRegionName(value?: string | null) {
  return (value || '').trim()
}

// ── HQ region ────────────────────────────────────────────────────────────────
// "HQ" is a special region: its relationships are maintained by people across regions and fields are often incomplete,
// so it is excluded from info/employee issue checks and from region and local office dashboard figures.
export const HQ_REGION = 'HQ';


/** Whether a record or account belongs to the HQ region (tolerates aliases and surrounding spaces) */
export function isHqRegion(value?: string | null) {
  return normalizeRegionName(value) === HQ_REGION;
}

/**
 * Whether the relationship's owner/filler (comma-separated employee IDs) contains any of the given identifiers.
 * Older data may identify people by employee ID or domain account, so match against a set of identifiers.
 */
export function isRelationPerson(
  record: { maintainer?: unknown; filler?: unknown } | null | undefined,
  identifiers: Array<string | null | undefined>,
) {
  const ids = new Set(identifiers.map((value) => String(value || '').trim()).filter(Boolean));
  if (!ids.size) return false;
  const matches = (field: unknown) =>
    String(field || '')
      .split(',')
      .map((value) => value.trim())
      .some((value) => value && ids.has(value));
  return matches(record?.maintainer) || matches(record?.filler);
}

/**
 * Whether this is "an HQ relationship the user maintains".
 * HQ relationships have no region approver (region admins cannot approve them and HQ does not take part), so the approval flow would hang forever;
 * so these relationships follow "whoever maintains it edits it": owners/fillers can edit directly, while the region field is still HQ-only.
 */
export function isOwnHqRelation(
  record: { region?: unknown; maintainer?: unknown; filler?: unknown } | null | undefined,
  identifiers: Array<string | null | undefined>,
) {
  if (!record) return false;
  if (!isHqRegion(typeof record.region === 'string' ? record.region : '')) return false;
  return isRelationPerson(record, identifiers);
}

export function getRegionNameVariants(value?: string | null) {
  const raw = (value || '').trim()
  return raw ? [raw] : []
}

export function getRegionLabel(value?: string | null) {
  return normalizeRegionName(value)
}

export const STAKEHOLDER_TYPE_OPTIONS = [
  'Government Agencies',
  'Media & KOLs',
  'Associations & Experts',
  'Other',
];

export const ADMIN_LEVEL_OPTIONS = [
  'Federal',
  'State',
  'County',
  'City',
  'Town & Local',
];

export const TITLE_LEVEL_OPTIONS = ['Senior', 'Mid-level', 'Junior'];

export const PRIORITY_OPTIONS = ['High Priority', 'Keep in Touch', 'Needs Improvement'];

export const INTERACTION_TYPE_OPTIONS = ['Visit', 'Site Visit', 'Call'];

// Database field name → display label
export const FIELD_LABELS: Record<string, string> = {
  id: 'ID',
  stakeholderType: 'Stakeholder Type',
  adminLevel: 'Government Level',
  targetCategoryList: 'Segment',
  city: 'City',
  orgName: 'Organization',
  department: 'Department',
  contactTitle: 'Contact Title',
  titleLevel: 'Seniority',
  contactName: 'Name',
  contactInfo: 'Phone or messaging',
  priority: 'Priority',
  maintainer: 'Owner',
  filler: 'Filler',
  maintainerOrg: 'Owner Team',
  maintainerDerivedRegionName: 'Owner Region',
  maintainerMilitaryBranchName: 'Branch',
  maintainerSecondaryOrgName: 'Office',
  region: 'Region',
  latestInteractionDate: 'Activity Date',
  latestInteractionRecord: 'Activity Notes (visit, site visit, call)',
  latestInteractionFeedback: 'Activity Feedback',
  totalInteractions: 'Total Activities',
  remark: 'Notes',
  relType: 'Type',
  contactLevel: 'Level',
  stance: 'Stance',
  focusAreas: 'Focus areas',
  myStrength: 'Your relationship',
  nextStep: 'Next step',
  nextStepDue: 'Next step due',
  createdAt: 'Created At',
  updatedAt: 'Updated At',
};

// Excelimport column mapping
export const EXCEL_COLUMN_MAP: Record<string, string> = {
  // INITIAL_IMPORT_TOOL_START
  // The initial import template is reduced to 11 columns; /api/import uses its own lightweight mapping, kept here only for reference with the same columns.
  'City': 'city',
  'Organization': 'orgName',
  'Department': 'department',
  'Contact': 'contactName',
  'Contact Title': 'contactTitle',
  'Contact Info': 'contactInfo',
  'Priority': 'priority',
  'Owner Employee ID': 'maintainer',
  'Filler Employee ID': 'filler',
  'Owner Team': 'maintainerOrg',
  'Notes': 'remark',
  // INITIAL_IMPORT_TOOL_END
};
