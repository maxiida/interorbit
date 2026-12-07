import { USE_DB } from './db';

/**
 * Server secrets (token signing, NextAuth JWT, settings encryption).
 *
 * In production with a database, a secret still set to the placeholder from .env.example is refused: anyone who
 * has read the example file could otherwise sign session tokens and cookies for any account. The demo
 * (USE_DB=false) holds only sample data, so it still starts with one.
 */

const PLACEHOLDER_SECRETS = new Set([
  'change_me_random_32_bytes',
  'change_me',
  'changeme',
  'secret',
  'your-secret',
  'your_secret',
  'replace_me',
]);

export function isPlaceholderSecret(value: string | undefined | null): boolean {
  const normalized = (value || '').trim().toLowerCase();
  return PLACEHOLDER_SECRETS.has(normalized) || normalized.startsWith('change_me') || normalized.startsWith('changeme');
}

/** Placeholder secrets are refused in production when real data is at stake (a database is in use). */
export function refusesPlaceholderSecrets(): boolean {
  return process.env.NODE_ENV === 'production' && USE_DB;
}

/** Whether a configured secret may be used here. */
function isUsableSecret(value: string): boolean {
  if (!value) return false;
  return !refusesPlaceholderSecrets() || !isPlaceholderSecret(value);
}

/** The first of `names` that is set. Throws when none is set, or the one found is a refused placeholder. */
export function readServerSecret(names: string[]): string {
  for (const name of names) {
    const value = (process.env[name] || '').trim();
    if (!value) continue;
    if (!isUsableSecret(value)) {
      throw new Error(`${name} is still the example placeholder. Set it to a long random value, e.g. the output of: openssl rand -base64 32`);
    }
    return value;
  }
  throw new Error(`Missing ${names.join(' or ')}`);
}
