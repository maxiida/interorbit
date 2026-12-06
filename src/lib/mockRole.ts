export type MockRole = 'HQ' | 'REGION' | 'LOCAL';

export const MOCK_ROLE_COOKIE = 'mock_role';
export const MOCK_ROLE_DEFAULT: MockRole = 'HQ';
export const MOCK_ROLES: MockRole[] = ['HQ', 'REGION', 'LOCAL'];

// Fixed simulation context: the region shown when role = REGION
export const MOCK_SIM_REGION = 'California';
// The display name matched against record.filler when role = LOCAL
export const MOCK_SIM_USER = 'James Carter';

export const MOCK_ROLE_LABELS: Record<MockRole, string> = {
  HQ: 'HQ',
  REGION: 'Region',
  LOCAL: 'Local',
};

/** Filter a record array by the current mock role. */
export function filterByMockRole<T extends { region: string; filler: string }>(
  records: T[],
  role: MockRole,
): T[] {
  if (role === 'HQ') return records;
  if (role === 'REGION') return records.filter(r => r.region === MOCK_SIM_REGION);
  return records.filter(r => r.filler === MOCK_SIM_USER);
}

/** Parse a mock role value from a cookie string, with default fallback. */
export function parseMockRole(value: string | null | undefined): MockRole {
  if (value && MOCK_ROLES.includes(value as MockRole)) return value as MockRole;
  return MOCK_ROLE_DEFAULT;
}

/** Demo account that signs in as each simulated role (all share one password, see demoUsers.ts). */
export const MOCK_ROLE_USERNAME: Record<MockRole, string> = {
  HQ: 'demo',
  REGION: 'demo-region',
  LOCAL: 'demo-local',
};
export const MOCK_DEMO_PASSWORD = 'demo';
