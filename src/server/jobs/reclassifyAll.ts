import * as fs from 'node:fs';
import * as path from 'node:path';
import prisma from '@/lib/prisma';
import {
  CLASSIFIABLE_RECORD_SELECT,
  classifyRecord,
  isClassifiable,
  loadClassificationTargets,
  mapWithConcurrency,
  type ClassifiableRecord,
  type ClassificationTargets,
} from '@/server/ai/classification/recordClassifier';

/**
 * Full reclassification (Settings → Full Reclassification, HQ only).
 *
 * Runs inside the server process, in the background: back up the current classification, dry-run a random
 * sample as a check, then reclassify region by region. When a region fails, the job pauses until an admin
 * chooses to skip that region or stop. Progress lives in memory; the backup and the final report are written
 * under tmp/reclassify-reports/<runId>/ so the last result survives a restart.
 */

export type ReclassifyDecision = 'skip' | 'abort';

type ProgressEvent = { type: string; ts: string } & Record<string, unknown>;

interface JobState {
  running: boolean;
  startedAt?: string;
  triggeredBy?: string;
  progress: ProgressEvent[];
  confirm: { region: string; error: string; resolve: (decision: ReclassifyDecision) => void } | null;
}

export const RECLASSIFY_REPORTS_DIR = path.join(process.cwd(), 'tmp', 'reclassify-reports');

/** A region whose failure rate passes this is treated as failed (usually the AI provider is down). */
const REGION_FAILURE_RATE = 0.5;
const REGION_FAILURE_MIN = 5;
/** The sample check stops the run when this share of the sample fails. */
const SAMPLE_FAILURE_RATE = 0.3;
/** How long a paused run waits for an admin before stopping by itself. */
const DECISION_TIMEOUT_MS = 6 * 60 * 60 * 1000;

const globalJob = globalThis as typeof globalThis & { __interorbitReclassifyJob?: JobState };

function state(): JobState {
  globalJob.__interorbitReclassifyJob ??= { running: false, progress: [], confirm: null };
  return globalJob.__interorbitReclassifyJob;
}

function emit(event: Record<string, unknown> & { type: string }) {
  state().progress.push({ ...event, ts: new Date().toISOString() });
}

function formatElapsed(ms: number) {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h${minutes % 60}m`;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function getReclassifyStatus() {
  const s = state();
  return {
    status: { running: s.running, startedAt: s.startedAt, triggeredBy: s.triggeredBy },
    progress: s.progress,
    confirmNeeded: s.confirm ? { waiting: true, region: s.confirm.region, error: s.confirm.error } : null,
  };
}

/** Answer a paused run. Returns false when no run is waiting. */
export function decideReclassify(decision: ReclassifyDecision): boolean {
  const s = state();
  if (!s.confirm) return false;
  const { resolve } = s.confirm;
  s.confirm = null;
  resolve(decision);
  return true;
}

export function readLastReclassifyReport() {
  try {
    if (!fs.existsSync(RECLASSIFY_REPORTS_DIR)) return null;
    const runs = fs.readdirSync(RECLASSIFY_REPORTS_DIR).filter((d) => d.startsWith('reclassify-all-')).sort().reverse();
    for (const run of runs) {
      const file = path.join(RECLASSIFY_REPORTS_DIR, run, 'final-report.json');
      if (fs.existsSync(file)) {
        const report = JSON.parse(fs.readFileSync(file, 'utf-8'));
        return { runId: run, timestamp: report.timestamp, report };
      }
    }
  } catch { /* no readable report */ }
  return null;
}

/**
 * Start a run in the background. Returns null when one is already running
 * (the caller reports who started it, from getReclassifyStatus()).
 */
export function startReclassifyAll(options: { concurrency: number; sampleSize: number; skipSample: boolean; triggeredBy: string }) {
  const s = state();
  if (s.running) return null;
  s.running = true;
  s.startedAt = new Date().toISOString();
  s.triggeredBy = options.triggeredBy;
  s.progress = [];
  s.confirm = null;

  void runReclassifyAll(options)
    .catch((error) => {
      console.error('[reclassify] run failed:', error);
      emit({ type: 'fatal', error: errorText(error) });
    })
    .finally(() => {
      const current = state();
      current.running = false;
      current.confirm = null;
    });

  return { startedAt: s.startedAt, triggeredBy: s.triggeredBy };
}

function waitForDecision(region: string, error: string): Promise<ReclassifyDecision> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (state().confirm?.region === region) decideReclassify('abort');
    }, DECISION_TIMEOUT_MS);
    state().confirm = {
      region,
      error,
      resolve: (decision) => {
        clearTimeout(timer);
        resolve(decision);
      },
    };
  });
}

async function runSample(records: ClassifiableRecord[], sampleSize: number, concurrency: number, targets: ClassificationTargets) {
  const pool = records.filter(isClassifiable);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const sample = pool.slice(0, sampleSize);
  const outcomes = await mapWithConcurrency(sample, concurrency, async (record) => {
    try {
      return await classifyRecord(prisma, record, targets, { write: false });
    } catch (error) {
      return { ok: false, error: errorText(error), usedAI: false, changed: false, stakeholderChanged: false, crossDomain: false, needsReview: true };
    }
  });

  const totalSampled = outcomes.length;
  const failedOutcomes = outcomes.filter((o) => !o.ok);
  const failed = failedOutcomes.length;
  const stakeholderChanged = outcomes.filter((o) => o.ok && o.stakeholderChanged).length;
  const crossDomain = outcomes.filter((o) => o.ok && o.crossDomain).length;
  const lowConf = outcomes.filter((o) => o.ok && o.needsReview).length;

  const warnings: string[] = [];
  if (totalSampled && stakeholderChanged / totalSampled > 0.5) {
    warnings.push('More than half of the sample would change relationship category; check the rules and target list');
  }
  if (totalSampled && crossDomain / totalSampled > 0.2) {
    warnings.push('Over 20% of the sample would move to a different kind of organization');
  }
  if (totalSampled && lowConf / totalSampled > 0.3) {
    warnings.push('Over 30% of the sample would need a manual check');
  }

  const errors: string[] = [];
  if (totalSampled === 0) errors.push('No records with a city and organization to sample');
  if (totalSampled && failed / totalSampled > SAMPLE_FAILURE_RATE) {
    errors.push(`${failed} of ${totalSampled} sampled records failed: ${failedOutcomes[0]?.error || 'unknown error'}`);
  }
  return { totalSampled, failed, crossDomain, lowConf, stakeholderChanged, warnings, errors };
}

async function runReclassifyAll(options: { concurrency: number; sampleSize: number; skipSample: boolean; triggeredBy: string }) {
  const started = Date.now();
  const runId = `reclassify-all-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const reportDir = path.join(RECLASSIFY_REPORTS_DIR, runId);

  const records = await prisma.prmRecord.findMany({
    where: { isDeleted: false },
    select: CLASSIFIABLE_RECORD_SELECT,
    orderBy: { id: 'asc' },
  }) as ClassifiableRecord[];

  // 1. Backup of everything the run may change, so it can be put back by hand.
  try {
    fs.mkdirSync(reportDir, { recursive: true });
    const backup = records.map(({ id, region, stakeholderType, targetCategoryId, adminLevel, titleLevel, relationStatus }) => (
      { id, region, stakeholderType, targetCategoryId, adminLevel, titleLevel, relationStatus }
    ));
    fs.writeFileSync(path.join(reportDir, 'backup.json'), JSON.stringify(backup), 'utf-8');
    emit({ type: 'backup_done', count: backup.length });
  } catch (error) {
    emit({ type: 'backup_failed', error: errorText(error) });
    emit({ type: 'fatal', error: 'Backup failed, so nothing was changed' });
    return;
  }

  const targets = await loadClassificationTargets(prisma);

  // 2. Dry-run sample: stop before writing anything when classification is clearly broken.
  if (!options.skipSample) {
    const sample = await runSample(records, options.sampleSize, options.concurrency, targets);
    if (sample.errors.length) {
      emit({ type: 'sample_failed', errors: sample.errors, warnings: sample.warnings });
      emit({ type: 'fatal', error: 'The sample check failed, so nothing was changed' });
      return;
    }
    emit({ type: 'sample_done', ...sample });
  }

  // 3. Region by region.
  const byRegion = new Map<string, ClassifiableRecord[]>();
  records.forEach((record) => {
    const list = byRegion.get(record.region) ?? [];
    list.push(record);
    byRegion.set(record.region, list);
  });
  const regions = Array.from(byRegion.keys()).sort((a, b) => a.localeCompare(b));

  let totalSuccess = 0;
  let totalFailed = 0;
  const skippedRegion: string[] = [];
  const regionReports: Record<string, unknown>[] = [];

  for (let index = 0; index < regions.length; index++) {
    const region = regions[index];
    const regionStarted = Date.now();
    const regionRecords = byRegion.get(region) ?? [];
    const counts = { success: 0, failed: 0, skipped: 0, ruleHit: 0, aiCalled: 0, changes: 0 };
    let regionError = '';

    try {
      const outcomes = await mapWithConcurrency(regionRecords, options.concurrency, async (record) => {
        if (!isClassifiable(record)) return null;
        try {
          return await classifyRecord(prisma, record, targets, { write: true });
        } catch (error) {
          return { ok: false, error: errorText(error), usedAI: false, changed: false, stakeholderChanged: false, crossDomain: false, needsReview: true };
        }
      });
      let firstError = '';
      outcomes.forEach((outcome) => {
        if (!outcome) { counts.skipped++; return; }
        if (outcome.usedAI) counts.aiCalled++; else counts.ruleHit++;
        if (!outcome.ok) {
          counts.failed++;
          firstError ||= outcome.error || '';
          return;
        }
        counts.success++;
        if (outcome.changed) counts.changes++;
      });
      const attempted = counts.success + counts.failed;
      if (counts.failed >= REGION_FAILURE_MIN && counts.failed / attempted > REGION_FAILURE_RATE) {
        regionError = `${counts.failed} of ${attempted} records failed: ${firstError || 'unknown error'}`;
      }
    } catch (error) {
      regionError = errorText(error);
    }

    totalSuccess += counts.success;
    totalFailed += counts.failed;
    regionReports.push({ region, records: regionRecords.length, ...counts, elapsed: formatElapsed(Date.now() - regionStarted), error: regionError || undefined });

    if (!regionError) {
      emit({ type: 'region_done', region, index: index + 1, total: regions.length, records: regionRecords.length, ...counts, elapsed: formatElapsed(Date.now() - regionStarted) });
      continue;
    }

    emit({ type: 'region_failed', region, index: index + 1, total: regions.length, error: regionError });
    emit({ type: 'confirm_needed', region, error: regionError });
    const decision = await waitForDecision(region, regionError);
    emit({ type: 'confirm_taken', region, decision });
    skippedRegion.push(region);
    if (decision === 'abort') {
      skippedRegion.push(...regions.slice(index + 1));
      break;
    }
  }

  // 4. Final report.
  const totalElapsed = formatElapsed(Date.now() - started);
  const report = {
    timestamp: new Date().toISOString(),
    runId,
    triggeredBy: options.triggeredBy,
    totalRecords: records.length,
    totalSuccess,
    totalFailed,
    totalElapsed,
    skippedRegion,
    regions: regionReports,
  };
  try {
    fs.writeFileSync(path.join(reportDir, 'final-report.json'), JSON.stringify(report, null, 2), 'utf-8');
  } catch (error) {
    console.error('[reclassify] could not write the final report:', error);
  }
  emit({ type: 'complete', elapsed: totalElapsed, totalRecords: records.length, totalSuccess, totalFailed, skippedRegion });
}
