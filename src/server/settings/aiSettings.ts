import prisma from '@/lib/prisma';
import { USE_DB } from '@/lib/db';
import { decryptSecret, encryptSecret } from './secretBox';

/**
 * AI provider settings (OpenAI-compatible).
 *
 * Resolution order:
 *   1. Values saved in Settings → Integrations & AI (database, self-hosted mode only)
 *   2. Environment variables OPENAI_BASE_URL / OPENAI_API_KEY / OPENAI_MODEL
 */

const SETTING_KEY = 'ai.provider';
const CACHE_TTL_MS = 30_000;

export type AiSettingsSource = 'database' | 'env' | 'none';

export interface AiSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
  source: AiSettingsSource;
}

interface StoredAiSettings {
  baseUrl: string;
  model: string;
  apiKeyEncrypted: string;
}

let cache: { value: AiSettings; expiresAt: number } | null = null;

function fromEnv(): AiSettings {
  const baseUrl = process.env.OPENAI_BASE_URL || process.env.OPENAI_COMPAT_BASE_URL || '';
  const apiKey = process.env.OPENAI_API_KEY || '';
  const model = process.env.OPENAI_MODEL || '';
  const configured = Boolean(baseUrl && apiKey && model);
  return { baseUrl, apiKey, model, source: configured ? 'env' : 'none' };
}

async function fromDatabase(): Promise<AiSettings | null> {
  if (!USE_DB) return null;
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: SETTING_KEY } });
    if (!row) return null;
    const stored = JSON.parse(row.value) as Partial<StoredAiSettings>;
    const apiKey = stored.apiKeyEncrypted ? decryptSecret(stored.apiKeyEncrypted) || '' : '';
    if (!stored.baseUrl || !stored.model || !apiKey) return null;
    return { baseUrl: stored.baseUrl, apiKey, model: stored.model, source: 'database' };
  } catch (error) {
    console.warn('[ai-settings] failed to read database settings, falling back to env', error);
    return null;
  }
}

export async function getAiSettings(): Promise<AiSettings> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.value;
  const value = (await fromDatabase()) ?? fromEnv();
  cache = { value, expiresAt: now + CACHE_TTL_MS };
  return value;
}

export function isAiSettingsEditable() {
  return USE_DB;
}

export async function saveAiSettings(
  input: { baseUrl: string; model: string; apiKey?: string },
  userId: string,
): Promise<void> {
  const existing = await prisma.appSetting.findUnique({ where: { key: SETTING_KEY } });
  const previous = existing ? (JSON.parse(existing.value) as Partial<StoredAiSettings>) : {};
  // Keep the stored key only for the address it was entered for, so changing the URL cannot
  // send the existing key to a different server.
  const sameAddress = (previous.baseUrl || '').replace(/\/+$/, '') === input.baseUrl.replace(/\/+$/, '');
  if (!input.apiKey && previous.apiKeyEncrypted && !sameAddress) {
    throw new Error('Enter the API key again when you change the API base URL');
  }
  const apiKeyEncrypted = input.apiKey ? encryptSecret(input.apiKey) : previous.apiKeyEncrypted || '';
  if (!apiKeyEncrypted) throw new Error('Enter an API Key');

  const value: StoredAiSettings = { baseUrl: input.baseUrl, model: input.model, apiKeyEncrypted };
  await prisma.appSetting.upsert({
    where: { key: SETTING_KEY },
    create: { key: SETTING_KEY, value: JSON.stringify(value), updatedByUserId: userId },
    update: { value: JSON.stringify(value), updatedByUserId: userId },
  });
  cache = null;
}

export async function clearAiSettings(): Promise<void> {
  await prisma.appSetting.deleteMany({ where: { key: SETTING_KEY } });
  cache = null;
}
