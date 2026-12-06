import * as crypto from 'crypto';

/**
 * Symmetric encryption for secrets stored in the database (AES-256-GCM).
 * The key is derived from SETTINGS_ENCRYPTION_KEY, falling back to NEXTAUTH_SECRET.
 * Changing that secret makes previously stored values unreadable (they must be re-entered).
 */

function key(): Buffer {
  const secret = process.env.SETTINGS_ENCRYPTION_KEY || process.env.NEXTAUTH_SECRET || '';
  if (!secret) throw new Error('Missing SETTINGS_ENCRYPTION_KEY or NEXTAUTH_SECRET, so the key cannot be stored encrypted');
  return crypto.createHash('sha256').update(`interorbit-settings:${secret}`).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), data.toString('base64')].join(':');
}

export function decryptSecret(payload: string): string | null {
  try {
    const [version, iv, tag, data] = payload.split(':');
    if (version !== 'v1' || !iv || !tag || !data) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** "sk-abc…wxyz" style preview; never returns the full secret. */
export function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 8) return '••••';
  return `${secret.slice(0, 3)}…${secret.slice(-4)}`;
}
