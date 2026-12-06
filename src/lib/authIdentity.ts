export function getEntraEmailLikeValue(input: {
  email?: unknown;
  preferred_username?: unknown;
  upn?: unknown;
}): string | null {
  const candidates = [input.email, input.preferred_username, input.upn];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const normalized = candidate.trim();
    if (normalized) return normalized;
  }
  return null;
}

function normalizeIdentityValue(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return normalized || null;
}

export function extractDomainAccount(value: string | null | undefined): string | null {
  const normalized = normalizeIdentityValue(value);
  if (!normalized) return null;

  const slashIndex = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'));
  const accountSource = slashIndex >= 0 ? normalized.slice(slashIndex + 1) : normalized;
  const atIndex = accountSource.indexOf('@');
  const account = atIndex >= 0 ? accountSource.slice(0, atIndex) : accountSource;
  return account || null;
}

export function resolveEntraIdentity(input: {
  email?: unknown;
  preferred_username?: unknown;
  upn?: unknown;
}): { raw: string | null; account: string | null } {
  const raw = normalizeIdentityValue(getEntraEmailLikeValue(input));
  return {
    raw,
    account: extractDomainAccount(raw),
  };
}
