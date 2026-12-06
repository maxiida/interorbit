/**
 * Integration slots.
 *
 * Every external system is optional. An integration is "enabled" only when all of
 * its environment variables are present; otherwise the related UI is hidden and
 * the related API returns a clear "not configured" error instead of failing.
 */

function has(...keys: string[]) {
  return keys.every((key) => Boolean((process.env[key] || '').trim()));
}

export function isAzureAdConfigured() {
  return has('AZURE_AD_CLIENT_ID', 'AZURE_AD_CLIENT_SECRET', 'AZURE_AD_TENANT_ID');
}

export type IntegrationKey = 'azureAd' | 'directory' | 'ai' | 'wecomBot' | 'syncJobs' | 'alertEmail' | 'system';

/** One environment variable behind an integration. Only whether it is set is reported, never its value. */
export interface IntegrationVar {
  name: string;
  label: string;
  hint: string;
  set: boolean;
  /** Shown as "Optional" in Settings; an integration does not need it to turn on. */
  optional?: boolean;
}

export interface IntegrationStatus {
  key: IntegrationKey;
  label: string;
  description: string;
  configured: boolean;
  envVars: string[];
  vars?: IntegrationVar[];
}

/** Builds the per-variable list for Settings from (name, label, hint, optional?) tuples. */
export function describeVars(list: Array<[name: string, label: string, hint: string, optional?: boolean]>): IntegrationVar[] {
  return list.map(([name, label, hint, optional]) => ({ name, label, hint, set: has(name), optional: optional || undefined }));
}
