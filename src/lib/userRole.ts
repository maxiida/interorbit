/** Display label for a user role. */
export type AppRole = 'HQ' | 'REGION' | 'LOCAL';

export const REGION_ROLE_VALUES = ['REGION', 'REGION_MANAGER'] as const;

export function normalizeRole(role?: string | null): AppRole {
  // 'BG' is the legacy name for HQ; databases created before the rename still store it.
  if (role === 'HQ' || role === 'BG') return 'HQ';
  if (REGION_ROLE_VALUES.includes(role as typeof REGION_ROLE_VALUES[number]) || role === 'REGION_USER') return 'REGION';
  return 'LOCAL';
}

export function isRegionRole(role?: string | null): boolean {
  return normalizeRole(role) === 'REGION';
}

export function roleLabel(role?: string): string {
  const normalizedRole = normalizeRole(role);
  if (normalizedRole === 'HQ') return 'HQ account';
  if (normalizedRole === 'REGION') return 'Region admin';
  return 'Level-2 org account';
}

/**
 * Return undefined when value is a raw numeric org/company code (4+ consecutive digits only).
 * Otherwise return the trimmed value. Use this before displaying company/org names from the
 * User table, which stores MDM codes rather than human-readable names.
 */
export function safeOrgName(value?: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || /^\d{4,}$/.test(trimmed)) return undefined;
  return trimmed;
}
