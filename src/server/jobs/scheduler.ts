import { PrismaClient } from '@prisma/client';
import cron from 'node-cron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import prisma from '@/lib/prisma';
import { syncLocalUsersFromMdm } from './syncUsers';
import { runSyncMdmOrganizations, runSyncOrgRegionMappings } from './syncOrgs';
import type { JobStats } from './types';
import { APP_TIME_ZONE, nowLocal } from '@/lib/appTime';

const LOCK_NAME = 'interorbit_daily_sync';
const MDM_UPDATE_DATE = '20180101';

// ── Advisory lock — dedicated single-connection client ───────────────────────
//
// MySQL advisory locks are connection-scoped: GET_LOCK and RELEASE_LOCK MUST
// run on the same connection. Prisma's shared connection pool can assign them
// to different connections, making the lock unreliable. A dedicated client
// with connection_limit=1 guarantees all lock queries use the same connection.

const g = globalThis as typeof globalThis & { _interorbitLockClient?: PrismaClient };

function getLockClient(): PrismaClient {
  if (!g._interorbitLockClient) {
    const base = process.env.DATABASE_URL ?? '';
    const url = base.includes('?') ? `${base}&connection_limit=1` : `${base}?connection_limit=1`;
    g._interorbitLockClient = new PrismaClient({ datasources: { db: { url } } });
  }
  return g._interorbitLockClient;
}

type LockRow = { acquired: number | bigint };

async function acquireAdvisoryLock(): Promise<boolean> {
  try {
    const lc = getLockClient();
    const rows = await lc.$queryRaw<LockRow[]>`SELECT GET_LOCK(${LOCK_NAME}, 0) AS acquired`;
    return Number(rows[0]?.acquired ?? 0) === 1;
  } catch (err) {
    console.error('[Scheduler] GET_LOCK error:', err instanceof Error ? err.message : err);
    return false;
  }
}

async function releaseAdvisoryLock(): Promise<void> {
  try {
    const lc = getLockClient();
    await lc.$queryRaw`SELECT RELEASE_LOCK(${LOCK_NAME})`;
  } catch {
    // best effort — connection recycle will release naturally
  }
}

// ── Job runner ────────────────────────────────────────────────────────────────

async function runJob(jobName: string, fn: () => Promise<JobStats>): Promise<void> {
  const startedAt = nowLocal();
  const run = await prisma.syncJobRun.create({ data: { jobName, startedAt, status: 'running' } });

  try {
    const stats = await fn();
    await prisma.syncJobRun.update({
      where: { id: run.id },
      data: {
        finishedAt: nowLocal(),
        status: 'success',
        createdCount: stats.createdCount,
        updatedCount: stats.updatedCount,
        skippedCount: stats.skippedCount,
        failedCount: stats.failedCount,
        disabledCount: stats.disabledCount,
        warnings: stats.warnings.length > 0 ? stats.warnings.join('\n') : null,
      },
    });
    console.log(`[Scheduler] ${jobName} done — updated=${stats.updatedCount} disabled=${stats.disabledCount} failed=${stats.failedCount}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.syncJobRun.update({
      where: { id: run.id },
      data: { finishedAt: nowLocal(), status: 'failed', errorSummary: msg },
    });
    console.error(`[Scheduler] ${jobName} failed: ${msg}`);
  }
}

// ── Job dispatch ──────────────────────────────────────────────────────────────

function jobFn(jobName: string): () => Promise<JobStats> {
  if (jobName === 'sync_users') return () => syncLocalUsersFromMdm(prisma);
  if (jobName === 'sync_orgs') return () => runSyncMdmOrganizations(MDM_UPDATE_DATE);
  if (jobName === 'sync_org_region_mappings') return () => runSyncOrgRegionMappings(MDM_UPDATE_DATE);
  throw new Error(`Unknown job: ${jobName}`);
}

const ALL_JOBS = (process.env.SYNC_USERS_ENABLED ?? 'true') === 'true'
  ? ['sync_users', 'sync_orgs', 'sync_org_region_mappings'] as const
  : ['sync_orgs', 'sync_org_region_mappings'] as const;

// ── Public API ────────────────────────────────────────────────────────────────

async function sendWechatNotification(subject: string, body: string): Promise<void> {
  const url = process.env.WECHAT_WEBHOOK_URL;
  if (!url) return;
  try {
    const content = `## ${subject}\n\n${body}`;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msgtype: 'markdown', markdown: { content } }),
    });
  } catch (err) {
    console.warn('[Scheduler] Notification send failed:', err instanceof Error ? err.message : err);
  }
}

export async function runDailySync(): Promise<void> {
  const acquired = await acquireAdvisoryLock();
  if (!acquired) {
    console.log('[Scheduler] Advisory lock not acquired; skipping this run (another instance is running)');
    return;
  }

  console.log('[Scheduler] Starting daily sync');
  const startedAt = Date.now();
  const results: Array<{ name: string; stats: JobStats | null; error: string }> = [];

  try {
    for (const name of ALL_JOBS) {
      try {
        const stats = await jobFn(name)();
        results.push({ name, stats, error: '' });
        console.log(`[Scheduler] ${name} done — updated=${stats.updatedCount} disabled=${stats.disabledCount} failed=${stats.failedCount}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        results.push({ name, stats: null, error: msg });
        console.error(`[Scheduler] ${name} failed: ${msg}`);
      }
    }
  } finally {
    await releaseAdvisoryLock();
    console.log('[Scheduler] Daily sync finished; advisory lock released');
  }

  // Send notification
  const elapsed = Math.ceil((Date.now() - startedAt) / 1000);
  const elapsedStr = elapsed >= 60 ? `${Math.floor(elapsed / 60)}m${elapsed % 60}s` : `${elapsed}s`;
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-US', { timeZone: APP_TIME_ZONE });
  const timeStr = now.toLocaleTimeString('en-US', { timeZone: APP_TIME_ZONE, hour: '2-digit', minute: '2-digit' });
  const hasError = results.some((r) => r.error || (r.stats?.failedCount ?? 0) > 0);

  // Query current database totals
  let dbTotals = { activeUsers: 0, totalOrgs: 0, activeOrgs: 0, activeMappings: 0 };
  try {
    const [activeUsers, totalOrgs, activeOrgs, activeMappings] = await Promise.all([
      prisma.user.count({ where: { isActive: true } }),
      prisma.mdmOrganization.count(),
      prisma.mdmOrganization.count({ where: { isActive: true } }),
      prisma.orgRegionMapping.count({ where: { isActive: true } }),
    ]);
    dbTotals = { activeUsers, totalOrgs, activeOrgs, activeMappings };
  } catch { /* a query failure does not block the notification */ }

  const lines: string[] = [];
  lines.push(`## Interorbit MDM daily sync — ${dateStr}`);
  lines.push('');
  lines.push(`> ${hasError ? '⚠️ Some jobs failed' : '✅ All succeeded'} | Finished at ${timeStr} | Total time ${elapsedStr}`);
  lines.push('');

  // ── People sync ──
  const usersResult = results.find((r) => r.name === 'sync_users');
  if (usersResult) {
    lines.push('### 👥 People sync');
    if (usersResult.error) {
      lines.push(`❌ Job failed: ${usersResult.error.slice(0, 150)}`);
    } else if (usersResult.stats) {
      const s = usersResult.stats;
      const extra = s.extra ?? {};
      const totalChecked = extra.totalChecked as number ?? 0;
      const activeCount = extra.activeCount as number ?? dbTotals.activeUsers;
      const disabledNames = (extra.disabledNames as string[]) ?? [];
      lines.push(`- Checked: **${totalChecked}** people | Profiles updated: **${s.updatedCount}** people`);
      lines.push(`- Deactivated this run: **${s.disabledCount}** people | Not found in MDM: ${s.skippedCount} people | Failed: ${s.failedCount > 0 ? `**${s.failedCount}**` : '0'} people`);
      lines.push(`- Active users total: **${activeCount}** people`);
      if (disabledNames.length > 0) {
        lines.push(`- Deactivated: ${disabledNames.slice(0, 5).join(', ')}${disabledNames.length > 5 ? ` and ${disabledNames.length} people in total` : ''}`);
      }
      const relationStatusUpdated = extra.relationStatusUpdated as number ?? 0;
      const orphanFixed = extra.orphanFixed as number ?? 0;
      if (relationStatusUpdated > 0) {
        lines.push(`- Relationship status updates from departures: **${relationStatusUpdated}**`);
      }
      if (orphanFixed > 0) {
        lines.push(`- Orphan employee IDs filled in: **${orphanFixed}** people`);
      }
      if (s.failedCount > 0) {
        lines.push(`- ⚠️ Failure reasons: ${s.warnings.slice(0, 3).join('; ')}`);
      }
    }
    lines.push('');
  }

  // ── Org sync ──
  const orgsResult = results.find((r) => r.name === 'sync_orgs');
  if (orgsResult) {
    lines.push('### 🏢 Org sync');
    if (orgsResult.error) {
      lines.push(`❌ Job failed: ${orgsResult.error.slice(0, 150)}`);
    } else if (orgsResult.stats) {
      const s = orgsResult.stats;
      const extra = s.extra ?? {};
      const totalFetched = extra.totalFetched as number ?? 0;
      const unchangedCount = extra.unchangedCount as number ?? s.skippedCount;
      const deactivatedCount = extra.deactivatedCount as number ?? s.disabledCount;
      lines.push(`- MDM fetched: **${totalFetched.toLocaleString()}**`);
      lines.push(`- Created ${s.createdCount} | Updated ${s.updatedCount} | Unchanged ${unchangedCount.toLocaleString()} | Deactivated ${deactivatedCount} | Failed ${s.failedCount > 0 ? `**${s.failedCount}**` : '0'}`);
      lines.push(`- Active orgs in database: **${dbTotals.activeOrgs.toLocaleString()}** of ${dbTotals.totalOrgs.toLocaleString()} total`);
      if (s.failedCount > 0) {
        lines.push(`- ⚠️ Failure reasons (first 3): ${s.warnings.slice(0, 3).join('; ')}`);
      }
    }
    lines.push('');
  }

  // ── Region mapping ──
  const mappingResult = results.find((r) => r.name === 'sync_org_region_mappings');
  if (mappingResult) {
    lines.push('### 🗺️ Region mapping sync');
    if (mappingResult.error) {
      lines.push(`❌ Job failed: ${mappingResult.error.slice(0, 150)}`);
    } else if (mappingResult.stats) {
      const s = mappingResult.stats;
      const extra = s.extra ?? {};
      const totalOrgsFetched = extra.totalOrganizationsFetched as number ?? 0;
      const totalMappingsFetched = extra.totalMappingsFetched as number ?? 0;
      const unchangedCount = extra.unchangedCount as number ?? s.skippedCount;
      const deactivatedCount = extra.deactivatedCount as number ?? s.disabledCount;
      lines.push(`- MDM orgs fetched: ${totalOrgsFetched.toLocaleString()} | Mappings: ${totalMappingsFetched.toLocaleString()}`);
      lines.push(`- Created ${s.createdCount} | Updated ${s.updatedCount} | Unchanged ${unchangedCount.toLocaleString()} | Deactivated ${deactivatedCount} | Failed ${s.failedCount > 0 ? `**${s.failedCount}**` : '0'}`);
      lines.push(`- Active mappings in database: **${dbTotals.activeMappings.toLocaleString()}**`);
      if (s.failedCount > 0) {
        lines.push(`- ⚠️ Failure reasons (first 3): ${s.warnings.slice(0, 3).join('; ')}`);
      }
    }
    lines.push('');
  }

  const subject = hasError
    ? '[Interorbit MDM sync] ⚠️ Some jobs failed; please check'
    : '[Interorbit MDM sync] ✅ Done';

  await sendWechatNotification(subject, lines.join('\n'));
}

// ── Daily classification backfill ────────────────────────────────────────────────────────────────

async function runDailyClassify(): Promise<void> {
  const startedAt = Date.now();
  const projectRoot = path.resolve(process.cwd());
  console.log('[Scheduler] Starting daily classification backfill');

  // Run the script as a child process; --notify=none so the script does not send its own notification (the scheduler sends one)
  const { exitCode, output } = await new Promise<{ exitCode: number; output: string }>((resolve) => {
    const child = spawn('npx', ['tsx', 'scripts/daily-classify.ts', '--notify=none'], {
      cwd: projectRoot,
      env: { ...process.env },
    });
    let buf = '';
    child.stdout.on('data', (d: Buffer) => { buf += d.toString(); });
    child.stderr.on('data', (d: Buffer) => { buf += d.toString(); });
    child.on('close', (code) => resolve({ exitCode: code ?? 1, output: buf }));
  });

  const elapsed = Math.ceil((Date.now() - startedAt) / 1000);
  const elapsedStr = elapsed >= 60 ? `${Math.floor(elapsed / 60)}m${elapsed % 60}s` : `${elapsed}s`;
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-US', { timeZone: APP_TIME_ZONE });
  const timeStr = now.toLocaleTimeString('en-US', { timeZone: APP_TIME_ZONE, hour: '2-digit', minute: '2-digit' });

  // Read the latest summary.json
  let summary: Record<string, unknown> | null = null;
  try {
    const reportsDir = path.join(projectRoot, 'tmp', 'daily-classify-reports');
    if (fs.existsSync(reportsDir)) {
      const latest = fs.readdirSync(reportsDir)
        .filter((d) => d.startsWith('daily-classify-'))
        .sort()
        .reverse()[0];
      if (latest) {
        const p = path.join(reportsDir, latest, 'summary.json');
        if (fs.existsSync(p)) summary = JSON.parse(fs.readFileSync(p, 'utf-8'));
      }
    }
  } catch { /* noop */ }

  const lines: string[] = [];

  if (exitCode !== 0) {
    lines.push(`## Interorbit daily classification backfill — ${dateStr}`);
    lines.push('');
    lines.push(`> ❌ Script exited unexpectedly (exit ${exitCode}) | ${timeStr} | Time ${elapsedStr}`);
    lines.push('');
    lines.push(`Error output (last 500 characters):\n\`\`\`\n${output.slice(-500)}\n\`\`\``);
    await sendWechatNotification('[Interorbit daily classification] ❌ Script exited unexpectedly', lines.join('\n'));
    console.error('[Scheduler] Daily classification backfill exited unexpectedly,exit code:', exitCode);
    return;
  }

  const totalPending = (summary?.totalPending as number) ?? 0;
  const totalClassified = (summary?.totalClassified as number) ?? 0;
  const totalFailed = (summary?.totalFailed as number) ?? 0;
  const perRegion = (summary?.perRegion as Array<Record<string, unknown>>) ?? [];

  lines.push(`## Interorbit daily classification backfill — ${dateStr}`);
  lines.push('');

  if (totalPending === 0) {
    lines.push(`> ✅ No new records to classify today | ${timeStr}`);
    await sendWechatNotification('[Interorbit daily classification] ✅ Nothing new to classify today', lines.join('\n'));
    console.log('[Scheduler] Daily classification backfill done — nothing to classify');
    return;
  }

  const hasError = totalFailed > 0;
  lines.push(`> ${hasError ? '⚠️ Partially failed' : '✅ All done'} | Finished at ${timeStr} | Total time ${elapsedStr}`);
  lines.push('');
  lines.push(`**Pending: ${totalPending} | Processed: ${totalClassified} | Failed: ${totalFailed}**`);
  lines.push('');

  const activeRegion = perRegion.filter((r) => (r.pending as number) > 0);
  if (activeRegion.length > 0) {
    lines.push('| Region | Pending | Succeeded | Failed | Rules | AI |');
    lines.push('|------|--------|------|------|------|-----|');
    for (const r of activeRegion) {
      const failMark = (r.failed as number) > 0 ? ' ❌' : '';
      lines.push(`| ${r.region} | ${r.pending} | ${r.classified} | ${r.failed}${failMark} | ${r.ruleHit} | ${r.aiCalled} |`);
    }
  }

  const subject = hasError
    ? `[Interorbit daily classification] ⚠️ ${totalClassified} done, ${totalFailed} failed`
    : `[Interorbit daily classification] ✅ ${totalClassified} classified`;

  await sendWechatNotification(subject, lines.join('\n'));
  console.log(`[Scheduler] Daily classification backfill done — pending=${totalPending} processed=${totalClassified} failed=${totalFailed} time=${elapsedStr}`);
}

/** Run a single named job with advisory lock + SyncJobRun record. Returns the run ID. */
export async function runSingleJob(jobName: string): Promise<number> {
  const fn = jobFn(jobName); // validates name, throws on unknown

  const acquired = await acquireAdvisoryLock();
  if (!acquired) throw new Error('Advisory lock not acquired; another sync job is running');

  const startedAt = nowLocal();
  const run = await prisma.syncJobRun.create({ data: { jobName, startedAt, status: 'running' } });

  try {
    const stats = await fn();
    await prisma.syncJobRun.update({
      where: { id: run.id },
      data: {
        finishedAt: nowLocal(),
        status: 'success',
        createdCount: stats.createdCount,
        updatedCount: stats.updatedCount,
        skippedCount: stats.skippedCount,
        failedCount: stats.failedCount,
        disabledCount: stats.disabledCount,
        warnings: stats.warnings.length > 0 ? stats.warnings.join('\n') : null,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.syncJobRun.update({
      where: { id: run.id },
      data: { finishedAt: nowLocal(), status: 'failed', errorSummary: msg },
    });
  } finally {
    await releaseAdvisoryLock();
  }

  return run.id;
}

/** Run all jobs serially with advisory lock. Returns run IDs. */
export async function runAllJobsManual(): Promise<number[]> {
  const acquired = await acquireAdvisoryLock();
  if (!acquired) throw new Error('Advisory lock not acquired; another sync job is running');

  const runIds: number[] = [];
  try {
    for (const name of ALL_JOBS) {
      const startedAt = nowLocal();
      const run = await prisma.syncJobRun.create({ data: { jobName: name, startedAt, status: 'running' } });
      runIds.push(run.id);

      try {
        const stats = await jobFn(name)();
        await prisma.syncJobRun.update({
          where: { id: run.id },
          data: {
            finishedAt: nowLocal(),
            status: 'success',
            createdCount: stats.createdCount,
            updatedCount: stats.updatedCount,
            skippedCount: stats.skippedCount,
            failedCount: stats.failedCount,
            disabledCount: stats.disabledCount,
            warnings: stats.warnings.length > 0 ? stats.warnings.join('\n') : null,
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await prisma.syncJobRun.update({
          where: { id: run.id },
          data: { finishedAt: nowLocal(), status: 'failed', errorSummary: msg },
        });
      }
    }
  } finally {
    await releaseAdvisoryLock();
  }

  return runIds;
}

// ── Scheduler init — singleton via globalThis (survives HMR) ─────────────────

const gScheduler = globalThis as typeof globalThis & { _interorbitSchedulerInitialized?: boolean };

export function initScheduler(): void {
  if (process.env.SYNC_JOBS_ENABLED !== 'true') {
    console.log('[Scheduler] SYNC_JOBS_ENABLED is not set to true; scheduled jobs not started');
    return;
  }

  if (gScheduler._interorbitSchedulerInitialized) {
    console.log('[Scheduler] Already initialized; skipping duplicate registration');
    return;
  }
  gScheduler._interorbitSchedulerInitialized = true;

  cron.schedule(
    '0 2 * * *',
    () => { runDailySync().catch((err) => console.error('[Scheduler] Unexpected error:', err)); },
    { timezone: APP_TIME_ZONE },
  );
  console.log(`[Scheduler] Daily sync job registered (02:00 ${APP_TIME_ZONE})`);

  cron.schedule(
    '0 3 * * *',
    () => { runDailyClassify().catch((err) => console.error('[Scheduler] Daily classification unexpected error:', err)); },
    { timezone: APP_TIME_ZONE },
  );
  console.log(`[Scheduler] Daily classification backfill job registered (03:00 ${APP_TIME_ZONE})`);
}
