import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { isDirectoryConfigured, getDirectoryProvider } from '@/server/directory';
import { getAiSettings } from '@/server/settings/aiSettings';
import { describeVars, isAzureAdConfigured, type IntegrationStatus } from '@/server/integrations/status';

export const dynamic = 'force-dynamic';

// GET /api/settings/integrations — which optional integrations are enabled
export async function GET() {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (user.role !== 'HQ') return NextResponse.json({ error: 'Only HQ admins can view this' }, { status: 403 });

  const ai = await getAiSettings();
  const directory = getDirectoryProvider();

  const items: IntegrationStatus[] = [
    {
      key: 'ai',
      label: 'AI model',
      description: 'Auto-classification, dashboard insights, decision support, and the Orbit assistant',
      configured: ai.source !== 'none',
      envVars: ['OPENAI_BASE_URL', 'OPENAI_API_KEY', 'OPENAI_MODEL'],
      vars: describeVars([
        ['OPENAI_BASE_URL', 'API base URL', 'Any OpenAI-compatible endpoint'],
        ['OPENAI_API_KEY', 'API key', 'Saved encrypted when entered in Settings'],
        ['OPENAI_MODEL', 'Model', 'e.g. gpt-4o-mini'],
        ['AI_TIMEOUT_MS', 'Request timeout', 'Milliseconds; 60000 when not set', true],
        ['AI_DEBUG', 'Debug logging', 'Logs AI requests on the server; never turn on in production', true],
      ]),
    },
    {
      key: 'azureAd',
      label: 'Microsoft Entra ID (Azure AD)',
      description: 'Sign in with a company Microsoft account; once configured, the login page shows an SSO button',
      configured: isAzureAdConfigured(),
      envVars: ['AZURE_AD_CLIENT_ID', 'AZURE_AD_CLIENT_SECRET', 'AZURE_AD_TENANT_ID'],
      vars: describeVars([
        ['AZURE_AD_TENANT_ID', 'Tenant ID', 'Directory (tenant) ID of the app registration'],
        ['AZURE_AD_CLIENT_ID', 'Client ID', 'Application (client) ID'],
        ['AZURE_AD_CLIENT_SECRET', 'Client secret', 'Created under Certificates & secrets'],
        ['NEXTAUTH_URL', 'Public URL', 'The sign-in callback is built from it'],
      ]),
    },
    {
      key: 'directory',
      label: `Directory service${directory.id !== 'none' ? ` (${directory.label})` : ''}`,
      description: 'Sync employees and orgs from HR / MDM, used by member search and the org dictionary',
      configured: isDirectoryConfigured('employee'),
      envVars: ['DIRECTORY_PROVIDER', 'MDM_BASE_URL', 'MDM_ACCESS_KEY'],
      vars: describeVars([
        ['DIRECTORY_PROVIDER', 'Provider', 'http-mdm or none; picked automatically when not set', true],
        ['MDM_BASE_URL', 'Master data URL', 'Paginated REST API for employees and orgs'],
        ['MDM_ACCESS_KEY', 'Access key', 'Sent with every directory request'],
        ['ORG_MAPPING_MDM_BASE_URL', 'Org mapping URL', 'Only if the org/region mapping lives elsewhere', true],
        ['ORG_MAPPING_MDM_ACCESS_KEY', 'Org mapping key', 'Only if the org/region mapping lives elsewhere', true],
      ]),
    },
    {
      key: 'wecomBot',
      label: 'WeCom group bot',
      description: 'Posts scheduled sync results (success or failure) to a WeCom group chat',
      configured: Boolean((process.env.WECHAT_WEBHOOK_URL || '').trim()),
      envVars: ['WECHAT_WEBHOOK_URL'],
      vars: describeVars([
        ['WECHAT_WEBHOOK_URL', 'Webhook URL', 'From the group chat: Add group bot → copy the webhook address'],
      ]),
    },
    {
      key: 'syncJobs',
      label: 'Scheduled sync',
      description: 'Nightly employee and org sync from the directory. Turn on for one instance only',
      configured: (process.env.SYNC_JOBS_ENABLED || '').trim() === 'true',
      envVars: ['SYNC_JOBS_ENABLED'],
      vars: describeVars([
        ['SYNC_JOBS_ENABLED', 'Run scheduled jobs', 'true only on the one instance that runs jobs'],
        ['SYNC_USERS_ENABLED', 'Include employee sync', 'Defaults to true', true],
      ]),
    },
    {
      key: 'alertEmail',
      label: 'Alert email (scripts)',
      description: 'Email alerts sent by the command-line scripts under scripts/',
      configured: ['ALERT_SMTP_HOST', 'ALERT_SMTP_USER', 'ALERT_SMTP_PASS', 'ALERT_EMAIL_TO'].every((k) => Boolean((process.env[k] || '').trim())),
      envVars: ['ALERT_SMTP_HOST', 'ALERT_SMTP_PORT', 'ALERT_SMTP_USER', 'ALERT_SMTP_PASS', 'ALERT_EMAIL_TO'],
      vars: describeVars([
        ['ALERT_SMTP_HOST', 'SMTP host', 'Mail server for alerts'],
        ['ALERT_SMTP_PORT', 'SMTP port', '587 when not set', true],
        ['ALERT_SMTP_USER', 'SMTP user', ''],
        ['ALERT_SMTP_PASS', 'SMTP password', ''],
        ['ALERT_EMAIL_TO', 'Send alerts to', 'One or more addresses'],
      ]),
    },
    {
      key: 'system',
      label: 'System',
      description: 'Core runtime: database, sign-in secrets and time zone',
      configured: ['DATABASE_URL', 'NEXTAUTH_SECRET'].every((k) => Boolean((process.env[k] || '').trim())),
      envVars: ['DATABASE_URL', 'NEXTAUTH_SECRET', 'NEXTAUTH_URL', 'USE_DB'],
      vars: describeVars([
        ['DATABASE_URL', 'Database', 'MySQL connection string'],
        ['USE_DB', 'Database mode', 'auto, true or false (demo data only)', true],
        ['NEXTAUTH_SECRET', 'Session secret', 'Signs sign-in sessions'],
        ['NEXTAUTH_URL', 'Public URL', 'Address people use to open Interorbit'],
        ['SETTINGS_ENCRYPTION_KEY', 'Settings encryption key', 'Encrypts keys saved in Settings; falls back to the session secret', true],
        ['NEXT_PUBLIC_APP_TIME_ZONE', 'Business time zone', 'Quarters and “today” use this zone', true],
      ]),
    },
  ];

  return NextResponse.json({ items });
}
