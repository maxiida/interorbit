/**
 * Interorbit bulk AI classification CLI
 *
 * Recommended flow:
 *   1. Import relationships into the database with the import script first
 *   2. Run a dry-run by region or import batch and review the report
 *   3. Commit to the database once confirmed
 *
 * Recommended commands:
 *   npm run classify:batch -- --region=Southeast --limit=10 --dry-run --concurrency=1
 *   npm run classify:batch -- --region=Southeast --limit=200 --dry-run --concurrency=8 --batchSize=100
 *   npm run classify:batch -- --region=Southeast --commit --concurrency=8 --batchSize=100
 *
 * Options:
 *   --concurrency       How many classification tasks run at once; 6 or 8
 *   --batchSize         How many records each batch reads/processes; not the same as concurrency
 *   --limit             Maximum number of records to process this run
 *   --region            Process by region
 *   --batchId           Process by import batch
 *   --dry-run           Only generate a preview and report; no DB writes (default)
 *   --commit            Write to the DB
 *   --rule-only         Use rules only; do not call AI
 *   --outputDir         Report output directory
 *   --onlyUnclassified  Kept for compatibility; by default only incompletely classified records are processed
 *   --includeClassified / --force
 *                       Allow processing fully classified records, possibly overwriting existing classifications
 *
 * By default only incompletely classified records are processed: any of stakeholderType, targetCategoryId, adminLevel,
 * titleLevel is empty. Fully classified records are included only with --includeClassified or --force
 * .
 *
 * Known load test results:
 *   rule-only: Southeast 100 records, concurrency=10, 0 failures
 *   Real AI dry-run:
 *     concurrency=1, limit=10, AI calls=1, failed=0, about 2.5 rec/s
 *     concurrency=3, limit=10, AI calls=1, failed=0, about 4.3 rec/s
 *     concurrency=5, limit=10, AI calls=1, failed=0, about 3.4 rec/s
 *     concurrency=8, limit=10, AI calls=1, failed=0, about 2.3 rec/s
 *     concurrency=8, limit=50, AI calls=20, failed=0, about 3.8 rec/s
 *   Current recommended production concurrency: 6 or 8
 *   2000 records estimate: about 8-12 minutes; with a high AI rate, possibly 15-25 minutes
 *
 * Dry-run by default: outputs a preview only, no DB writes. Pass --commit to write.
 */

import { PrismaClient } from '@prisma/client';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readFileSync } from 'node:fs';

// ─── Environment loading ────────────────────────────────────────────────────────────────

function loadEnv() {
  try {
    const envPath = path.resolve(__dirname, '..', '.env');
    const lines = readFileSync(envPath, 'utf-8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx < 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (!process.env[key]) process.env[key] = val;
    }
  } catch { /* noop */ }
}
loadEnv();

const prisma = new PrismaClient();

// eslint-disable-next-line @typescript-eslint/no-require-imports
const classificationModule = require('../src/server/ai/classification/service');
const analyzeRecordClassification = classificationModule.analyzeRecordClassification as (
  input: {
    city: string;
    orgName: string;
    department: string;
    contactTitle: string;
    contactName?: string;
    contactInfo?: string;
    maintainerOrg?: string;
    remark?: string;
  },
  opts?: { noAI?: boolean; targetOptions?: string[] },
) => Promise<{
  success: true;
  data: { stakeholderType: string; targetCategoryList: string; adminLevel: string; titleLevel: string; region: string };
  meta: {
    needAI: boolean;
    usedModel: string | null;
    warnings: string[];
    requiresManualReview?: boolean;
    classificationStatus?: 'SUCCESS' | 'AI_INFO_ANOMALY' | 'TECH_FAILED';
    classificationWarning?: string;
    manualReviewReason?: string;
    techFailedReason?: string;
  };
}>;
const DEFAULT_TARGET_OPTIONS: string[] = classificationModule.DEFAULT_TARGET_OPTIONS;
const INSUFFICIENT_INFO_LABEL: string = classificationModule.INSUFFICIENT_INFO_LABEL;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { runClassificationRules } = require('../src/server/ai/classification/rules');

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { reevaluateRelationStatus, checkDuplicateRelation } = require('../src/lib/relationStatus');

// ─── CLI options ─────────────────────────────────────────────────────────────────

function parseArgs() {
  const args = process.argv.slice(2);
  let batchId = '';
  let region = '';
  let commitMode = false;
  let dryRun = false;
  let ruleOnly = false;
  let onlyUnclassified = false;
  let includeClassified = false;
  let concurrency = 3;
  let batchSize = 100;
  let limit = 0;
  let outputDir = '';

  for (const arg of args) {
    if (arg.startsWith('--batchId=')) batchId = arg.slice('--batchId='.length).trim();
    if (arg.startsWith('--region=')) region = arg.slice('--region='.length).trim();
    if (arg === '--commit') commitMode = true;
    if (arg === '--dry-run' || arg === '--dryRun') dryRun = true;
    if (arg === '--rule-only' || arg === '--ruleOnly') ruleOnly = true;
    if (arg === '--onlyUnclassified') onlyUnclassified = true;
    if (arg === '--includeClassified' || arg === '--force') includeClassified = true;
    if (arg.startsWith('--concurrency=')) concurrency = Math.max(1, parseInt(arg.split('=')[1], 10) || 3);
    if (arg.startsWith('--batchSize=')) batchSize = Math.max(1, parseInt(arg.split('=')[1], 10) || 100);
    if (arg.startsWith('--limit=')) limit = Math.max(0, parseInt(arg.split('=')[1], 10) || 0);
    if (arg.startsWith('--outputDir=')) outputDir = path.resolve(arg.slice('--outputDir='.length).trim());
  }

  // Dry-run by default (unless --commit is passed explicitly)
  if (!commitMode) dryRun = true;

  return { batchId, region, commitMode, dryRun, ruleOnly, onlyUnclassified, includeClassified, concurrency, batchSize, limit, outputDir };
}

function printUsage() {
  console.error('Usage: npm run classify:batch -- --region=<region name> [--dry-run|--commit]');
  console.error('      npm run classify:batch -- --batchId=<id> [--dry-run|--commit]');
  console.error('Example: npm run classify:batch -- --region=Southeast --limit=10 --dry-run --concurrency=1');
}

function buildRecordWhere(params: { batchId: string; region: string; includeClassified: boolean }) {
  // No relationStatus filter: fetching only NORMAL would keep records flagged INFO_ANOMALY out of the queue
  // forever. Only records with an empty city/organization, which cannot be classified anyway, are excluded.
  const where: any = { isDeleted: false, NOT: [{ city: '' }, { orgName: '' }] };
  if (params.batchId) where.importBatchId = params.batchId;
  if (params.region) where.region = params.region;
  if (!params.includeClassified) {
    where.OR = [
      { stakeholderType: '' },
      { targetCategoryId: null },
      { adminLevel: '' },
      { titleLevel: '' },
    ];
  }
  return where;
}

function buildRelationStatusInput(record: any, finalStakeholderType: string) {
  const input: Record<string, unknown> = {
    stakeholderType: finalStakeholderType,
    maintainer: record.maintainer,
    filler: record.filler,
    region: record.region,
    city: record.city,
    orgName: record.orgName,
    department: record.department,
    contactTitle: record.contactTitle,
    contactName: record.contactName,
    contactInfo: record.contactInfo,
  };
  if ('maintainerRaw' in record) input.maintainerRaw = record.maintainerRaw;
  if ('fillerRaw' in record) input.fillerRaw = record.fillerRaw;
  return input;
}

function isBlankOrSlashForReport(value: unknown) {
  const text = String(value ?? '').trim();
  return !text || text === '/';
}

function buildRelationStatusReasonForReport(record: any, classifyResult: Awaited<ReturnType<typeof analyzeRecordClassification>>, status: string, isDuplicate: boolean) {
  if (status !== 'INFO_ANOMALY') return '';
  const reasons: string[] = [];
  if (isDuplicate) reasons.push('Duplicate relationship');
  const missingFields = [
    ['city', 'City'],
    ['orgName', 'Organization'],
    ['contactTitle', 'Title'],
    ['contactName', 'Contact'],
    ['contactInfo', 'Contact Info'],
    ['maintainer', 'Owner'],
    ['filler', 'Filler'],
  ]
    .filter(([field]) => isBlankOrSlashForReport(record[field]))
    .map(([, label]) => label);
  if (missingFields.length > 0) reasons.push(`Key fields empty or "/": ${missingFields.join(', ')}`);

  return reasons.length > 0 ? reasons.join('; ') : 'Flagged Incomplete Info by the shared relationStatus logic';
}

async function computeRelationStatus(prismaClient: PrismaClient, record: any, classifyResult: Awaited<ReturnType<typeof analyzeRecordClassification>>) {
  const isDup = await checkDuplicateRelation(prismaClient, {
    region: record.region,
    orgName: record.orgName,
    department: record.department,
    contactTitle: record.contactTitle,
    contactName: record.contactName,
  }, record.id);

  const status = await reevaluateRelationStatus(
    prismaClient,
    buildRelationStatusInput(record, classifyResult.data.stakeholderType),
    { isDuplicate: isDup },
  );

  return { status, isDuplicate: isDup };
}

// ─── Progress output ─────────────────────────────────────────────────────────────────

class ProgressTracker {
  private startTime = Date.now();
  total: number;
  processed = 0;
  success = 0;
  failed = 0;
  skipped = 0;
  ruleHit = 0;
  aiCalled = 0;
  aiSuccess = 0;
  aiFailed = 0;
  infoAnomaly = 0;
  empAnomalyKept = 0;
  manualReview = 0;
  private label: string;
  private concurrency: number;

  constructor(total: number, label: string, concurrency: number) {
    this.total = total;
    this.label = label;
    this.concurrency = concurrency;
  }

  tick() {
    this.processed++;
    if (this.processed % 5 === 0 || this.processed === this.total) this.print();
  }

  print() {
    const elapsed = (Date.now() - this.startTime) / 1000;
    const rate = this.processed / Math.max(elapsed, 0.1);
    const recordsPerMin = rate * 60;
    const avgMs = this.processed > 0 ? (elapsed * 1000) / this.processed : 0;
    const remaining = this.total - this.processed;
    const eta = remaining > 0 ? Math.ceil(remaining / rate) : 0;
    const pct = this.total > 0 ? ((this.processed / this.total) * 100).toFixed(1) : '0';
    const etaStr = eta > 60 ? `${Math.floor(eta / 60)}m${eta % 60}s` : `${eta}s`;
    process.stdout.write(
      `\r[${this.label}] total=${this.total} processed=${this.processed} (${pct}%) | success=${this.success} failed=${this.failed} manualReview=${this.manualReview} | usedAI=${this.aiCalled} rule=${this.ruleHit} | concurrency=${this.concurrency} avg=${avgMs.toFixed(0)}ms/rec ${recordsPerMin.toFixed(1)} records/min ETA=${etaStr}  `,
    );
  }

  finish() {
    this.print();
    process.stdout.write('\n');
  }
}

// ─── CSV helpers ─────────────────────────────────────────────────────────────────

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function writeCsv(filePath: string, headers: string[], rows: any[]) {
  const lines = [headers.join(',')];
  for (const row of rows) lines.push(headers.map((h) => csvEscape(row[h])).join(','));
  fs.writeFileSync(filePath, '﻿' + lines.join('\n'), 'utf-8');
}

// ─── retry ────────────────────────────────────────────────────────────────────

async function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

async function retryWithBackoff<T>(fn: () => Promise<T>, maxRetries = 5): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const is429 = msg.includes('429');
      const isRetryable = err instanceof Error && (is429 || msg.includes('5') || msg.includes('timeout'));
      if (!isRetryable || attempt >= maxRetries) throw err;
      // 429 needs a longer backoff (from 10s plus random jitter); other errors use a short backoff
      const baseDelay = is429 ? 10_000 : 1_000;
      const jitter = Math.floor(Math.random() * 3000);
      const delay = Math.min(baseDelay * Math.pow(2, attempt) + jitter, 60_000);
      console.log(`\n  Retry (${attempt + 1}/${maxRetries}), waiting ${(delay / 1000).toFixed(1)}s...${is429 ? ' [429 rate limited]' : ''}`);
      await sleep(delay);
    }
  }
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const { batchId, region, commitMode, dryRun, ruleOnly, includeClassified, concurrency, batchSize, limit, outputDir: rawOutputDir } = parseArgs();

  if (!batchId && !region) {
    printUsage();
    process.exit(1);
  }

  const label = region || batchId;
  console.log(`\n[${label}] Bulk AI classification`);
  console.log(`Mode: ${dryRun ? 'DRY-RUN' : 'COMMIT'}${ruleOnly ? ' + RULE-ONLY' : ''}`);
  console.log(`Concurrency: ${concurrency} (classification tasks at once)  Batch size: ${batchSize} (records read/processed per batch)${limit ? `  Limit: ${limit}` : ''}`);
  console.log(`Scope: ${includeClassified ? 'including fully classified records' : 'incompletely classified records only (default safe mode)'}\n`);
  if (concurrency > 8) {
    console.warn('[WARNING] concurrency=8 was verified on a 50-record sample with 20 AI calls; higher concurrency is unverified and may trigger timeouts/429/rate limits.');
  }
  if (commitMode && includeClassified) {
    console.warn('[WARNING] --includeClassified/--force is on; commit may overwrite existing complete classifications.');
  }

  // target options
  let targetOptions: string[];
  try {
    const targets = await prisma.targetCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' }, select: { name: true } });
    targetOptions = targets.length ? targets.map((t) => t.name) : [...DEFAULT_TARGET_OPTIONS];
  } catch {
    targetOptions = [...DEFAULT_TARGET_OPTIONS];
  }

  const where = buildRecordWhere({ batchId, region, includeClassified });

  const totalCount = await prisma.prmRecord.count({ where });
  const takeLimit = limit > 0 ? Math.min(limit, totalCount) : totalCount;

  const records = await prisma.prmRecord.findMany({
    where,
    orderBy: { id: 'asc' },
    include: { targetCategory: { select: { name: true } } },
    ...(limit > 0 ? { take: limit } : {}),
  });

  console.log(`Found ${totalCount} records${limit ? `, taking the first ${takeLimit} ` : ''}\n`);

  if (records.length === 0) {
    console.log('No records to classify; exiting.');
    await prisma.$disconnect();
    return;
  }

  const progress = new ProgressTracker(records.length, label, concurrency);
  const failRows: Array<{ id: number; reason: string }> = [];
  const statusChanges: Array<{ id: number; oldStatus: string; newStatus: string; stakeholderType: string }> = [];
  const manualReviewRows: Array<{ recordId: number; reason: string; stakeholderType: string; targetCategoryList: string; adminLevel: string; titleLevel: string }> = [];

  const fullResults: Array<Record<string, unknown>> = [];

  // Process in batches
  for (let offset = 0; offset < records.length; offset += batchSize) {
    const batch = records.slice(offset, offset + batchSize);

    for (let i = 0; i < batch.length; i += concurrency) {
      const chunk = batch.slice(i, i + concurrency);
      const results = await Promise.allSettled(
        chunk.map(async (record) => {
          const dryRow: Record<string, unknown> = {
            recordId: record.id,
            region: record.region,
            orgName: record.orgName,
            department: record.department,
            contactName: record.contactName,
            contactTitle: record.contactTitle,
            oldStakeholderType: record.stakeholderType,
            oldTargetCategory: record.targetCategory?.name || '',
            oldTargetCategoryId: record.targetCategoryId ?? '',
            oldAdminLevel: record.adminLevel,
            oldTitleLevel: record.titleLevel,
            ruleStakeholderType: '',
            ruleTargetCategory: '',
            ruleAdminLevel: '',
            ruleTitleLevel: '',
            aiStakeholderType: '',
            aiTargetCategory: '',
            aiAdminLevel: '',
            aiTitleLevel: '',
            finalStakeholderType: '',
            finalTargetCategory: '',
            finalTargetCategoryId: '',
            finalAdminLevel: '',
            finalTitleLevel: '',
            oldRelationStatus: record.relationStatus,
            relationStatus: record.relationStatus,
            relationStatusReason: '',
            newRelationStatus: '',
            classificationStatus: '',
            classificationWarning: '',
            manualReviewReason: '',
            techFailedReason: '',
            targetConfidence: '',
            targetReviewHint: '',
            targetDecisionReason: '',
            confidence: '',
            reason: '',
            warnings: '',
            usedAI: false,
            errorMessage: '',
          };

          try {
            // Run rules first
            let ruleResult: any = null;
            try {
              ruleResult = runClassificationRules(
                { city: record.city, orgName: record.orgName, department: record.department, contactTitle: record.contactTitle, contactName: record.contactName, contactInfo: record.contactInfo, remark: record.remark },
                { targetOptions },
              );
              dryRow.ruleStakeholderType = ruleResult.stakeholderType || '';
              dryRow.ruleTargetCategory = ruleResult.targetCategoryList || '';
              dryRow.ruleAdminLevel = ruleResult.adminLevel || '';
              dryRow.ruleTitleLevel = ruleResult.titleLevel || '';
            } catch { /* rules failed, continue to AI */ }

            let result: Awaited<ReturnType<typeof analyzeRecordClassification>>;

            result = await retryWithBackoff(() =>
              analyzeRecordClassification(
                {
                  city: record.city, orgName: record.orgName, department: record.department,
                  contactTitle: record.contactTitle, contactName: record.contactName,
                  contactInfo: record.contactInfo, maintainerOrg: record.maintainerOrg, remark: record.remark,
                },
                { noAI: ruleOnly, targetOptions },
              ),
            );

            if (result.meta.needAI && !ruleOnly) {
              progress.aiCalled++;
              progress.aiSuccess++;
              dryRow.usedAI = true;
              dryRow.aiStakeholderType = result.data.stakeholderType;
              dryRow.aiTargetCategory = result.data.targetCategoryList;
              dryRow.aiAdminLevel = result.data.adminLevel;
              dryRow.aiTitleLevel = result.data.titleLevel;
            } else {
              progress.ruleHit++;
            }

            dryRow.classificationStatus = result.meta.classificationStatus || 'SUCCESS';
            dryRow.classificationWarning = result.meta.classificationWarning || '';
            dryRow.manualReviewReason = result.meta.manualReviewReason || '';
            dryRow.techFailedReason = result.meta.techFailedReason || '';

            if (result.meta.classificationStatus === 'TECH_FAILED') {
              const reason = result.meta.techFailedReason || result.meta.classificationWarning || 'AI classification technical failure';
              throw new Error(reason);
            }

            dryRow.finalStakeholderType = result.data.stakeholderType;
            dryRow.finalTargetCategory = result.data.targetCategoryList;
            dryRow.finalAdminLevel = result.data.adminLevel;
            dryRow.finalTitleLevel = result.data.titleLevel;
            dryRow.warnings = result.meta.warnings?.join('; ') || '';

            // Low-confidence flag: use ruleResult.confidence.targetCategoryList to tell whether the fallback mapping was used
            if (result.data.targetCategoryList) {
              const ruleConf: number = ruleResult?.confidence?.targetCategoryList ?? 0;
              const ruleTarget: string | null = ruleResult?.targetCategoryList ?? null;
              const isStrongRule = ruleTarget && ruleTarget !== INSUFFICIENT_INFO_LABEL && ruleConf >= 0.7;
              const isFallbackRule = ruleTarget && ruleTarget !== INSUFFICIENT_INFO_LABEL && ruleConf < 0.7 && ruleConf > 0;
              if (isStrongRule) {
                dryRow.targetConfidence = 'HIGH';
                dryRow.targetReviewHint = '';
              } else if (isFallbackRule) {
                dryRow.targetConfidence = ruleConf >= 0.5 ? 'MEDIUM' : 'LOW';
                dryRow.targetReviewHint = ruleConf >= 0.5 ? 'Fallback mapping; spot-check recommended' : 'Closest mapping with low confidence; manual review recommended';
                dryRow.targetDecisionReason = ruleResult?.matched?.targetCategoryList || (ruleResult as any)?._note || '';
              } else {
                // AI or service-layer fallback
                dryRow.targetConfidence = 'MEDIUM';
                dryRow.targetReviewHint = '';
              }
            }

            // "Not Enough Info" does not take a key category dictionary slot, consistent with create/detail reclassification in the UI
            const cat = result.data.targetCategoryList && result.data.targetCategoryList !== INSUFFICIENT_INFO_LABEL
              ? await prisma.targetCategory.findFirst({ where: { name: result.data.targetCategoryList, isActive: true }, select: { id: true } })
              : null;
            dryRow.finalTargetCategoryId = cat?.id ?? '';

            // dry-run shares the relationStatus logic with commit; dry-run does not write.
            const statusResult = await computeRelationStatus(prisma, record, result);
            const newRelationStatus = statusResult.status;
            const relationReason = buildRelationStatusReasonForReport(record, result, newRelationStatus, statusResult.isDuplicate);

            if (newRelationStatus === 'INFO_ANOMALY') progress.infoAnomaly++;
            if (newRelationStatus === 'EMPLOYEE_ANOMALY' && (record.relationStatus === 'EMPLOYEE_ANOMALY' || record.relationStatus === 'Owner Inactive')) progress.empAnomalyKept++;

            dryRow.oldRelationStatus = record.relationStatus;
            dryRow.relationStatus = newRelationStatus;
            dryRow.relationStatusReason = relationReason;
            dryRow.newRelationStatus = newRelationStatus;

            // manual review decision
            const needsManualReview = Boolean(result.meta.requiresManualReview);
            const reviewReason = result.meta.manualReviewReason || result.meta.classificationWarning || '';

            if (needsManualReview) {
              manualReviewRows.push({
                recordId: record.id,
                reason: reviewReason,
                stakeholderType: result.data.stakeholderType,
                targetCategoryList: result.data.targetCategoryList || '',
                adminLevel: result.data.adminLevel || '',
                titleLevel: result.data.titleLevel || '',
              });
              dryRow.reason = reviewReason;
              progress.manualReview++;
            }
            if (relationReason) {
              dryRow.reason = [dryRow.reason, relationReason].filter(Boolean).join('; ');
            }

            if (!dryRun) {
              // "Not Enough Info" = classification ran but there was not enough info; write stakeholderType as is, status unaffected.
              // This matches create/detail reclassification in the UI, so the same case ends the same way from every entry point.
              await prisma.prmRecord.update({
                where: { id: record.id },
                data: {
                  stakeholderType: result.data.stakeholderType,
                  targetCategoryId: cat?.id ?? null,
                  adminLevel: result.data.adminLevel,
                  titleLevel: result.data.titleLevel,
                  relationStatus: newRelationStatus,
                },
              });
            }

            if (newRelationStatus !== record.relationStatus) {
              statusChanges.push({ id: record.id, oldStatus: record.relationStatus, newStatus: newRelationStatus, stakeholderType: result.data.stakeholderType });
            }

            progress.success++;
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            failRows.push({ id: record.id, reason: msg });
            dryRow.errorMessage = msg;
            if (!ruleOnly) progress.aiFailed++;
            progress.failed++;
          }

          fullResults.push(dryRow);
          progress.tick();
        }),
      );

      for (const r of results) {
        if (r.status === 'rejected') {
          progress.failed++;
          failRows.push({ id: -1, reason: r.reason?.message || String(r.reason) });
        }
      }

      // chunk Short pause between chunks so back-to-back concurrency does not trigger GC throttling
      if (i + concurrency < batch.length) {
        await sleep(800);
      }
    }
  }
  progress.finish();

  // ─── Summary output ───────────────────────────────────────────────────────────────

  console.log('\n---');
  console.log(`Summary: success=${progress.success} failed=${progress.failed} skipped=${progress.skipped}`);
  console.log(`Rule hits=${progress.ruleHit} AI calls=${progress.aiCalled} AI succeeded=${progress.aiSuccess} AI failed=${progress.aiFailed}`);
  console.log(`Incomplete info=${progress.infoAnomaly} owner issues kept=${progress.empAnomalyKept}`);
  console.log(`Manual review=${manualReviewRows.length} status changes=${statusChanges.length}`);
  if (dryRun) console.log('\n[DRY-RUN] The above is a preview; nothing was written to the database. Pass --commit to write.');

  // ─── Report files ───────────────────────────────────────────────────────────────

  const outputDir = rawOutputDir || path.resolve(__dirname, '../tmp/classify-reports');
  const runId = `classify-${label}-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
  const reportDir = path.join(outputDir, runId);
  if (!fs.existsSync(reportDir)) fs.mkdirSync(reportDir, { recursive: true });

  // summary.json
  const summary = {
    runId, batchId, region, mode: dryRun ? 'dry-run' : 'commit', ruleOnly,
    total: records.length, success: progress.success, failed: progress.failed, skipped: progress.skipped,
    includeClassified,
    ruleHit: progress.ruleHit, aiCalled: progress.aiCalled, aiSuccess: progress.aiSuccess, aiFailed: progress.aiFailed,
    infoAnomaly: progress.infoAnomaly, empAnomalyKept: progress.empAnomalyKept,
    manualReview: manualReviewRows.length, statusChanges: statusChanges.length,
    timestamp: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(reportDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf-8');

  // summary.md
  const mdLines = [
    `# Classification report — ${runId}`,
    '',
    `| Item | Count |`,
    `|---|---|`,
    `| Mode | ${dryRun ? 'dry-run' : 'commit'} |`,
    `| Total | ${records.length} |`,
    `| Scope | ${includeClassified ? 'Including fully classified records' : 'Incompletely classified records only'} |`,
    `| Succeeded | ${progress.success} |`,
    `| Failed | ${progress.failed} |`,
    `| Skipped | ${progress.skipped} |`,
    `| Rule hits | ${progress.ruleHit} |`,
    `| AI calls | ${progress.aiCalled} |`,
    `| Incomplete info | ${progress.infoAnomaly} |`,
    `| Manual review | ${manualReviewRows.length} |`,
    `| Status changes | ${statusChanges.length} |`,
  ];
  fs.writeFileSync(path.join(reportDir, 'summary.md'), mdLines.join('\n'), 'utf-8');

  // CSVs
  if (failRows.length > 0) {
    writeCsv(path.join(reportDir, 'failed.csv'), ['id', 'reason'], failRows);
  }

  if (manualReviewRows.length > 0) {
    writeCsv(path.join(reportDir, 'manual_review.csv'), ['recordId', 'reason', 'stakeholderType', 'targetCategoryList', 'adminLevel', 'titleLevel'], manualReviewRows);
  }

  if (statusChanges.length > 0) {
    writeCsv(path.join(reportDir, 'status_changes.csv'), ['id', 'oldStatus', 'newStatus', 'stakeholderType'], statusChanges);
  }

  const fullResultHeaders = [
    'recordId', 'region', 'orgName', 'department', 'contactName', 'contactTitle',
    'oldStakeholderType', 'oldTargetCategory', 'oldTargetCategoryId', 'oldAdminLevel', 'oldTitleLevel',
    'ruleStakeholderType', 'ruleTargetCategory', 'ruleAdminLevel', 'ruleTitleLevel',
    'aiStakeholderType', 'aiTargetCategory', 'aiAdminLevel', 'aiTitleLevel',
    'finalStakeholderType', 'finalTargetCategory', 'finalTargetCategoryId', 'finalAdminLevel', 'finalTitleLevel',
    'oldRelationStatus', 'newRelationStatus', 'relationStatus', 'relationStatusReason',
    'classificationStatus', 'classificationWarning', 'manualReviewReason', 'techFailedReason',
    'targetConfidence', 'targetReviewHint', 'targetDecisionReason',
    'confidence', 'reason', 'warnings', 'usedAI', 'errorMessage',
  ];
  if (fullResults.length > 0) {
    writeCsv(path.join(reportDir, dryRun ? 'dry_run_full.csv' : 'commit_full.csv'), fullResultHeaders, fullResults);
  }

  console.log(`\nReport written to: ${reportDir}/`);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  prisma.$disconnect().catch(() => {});
  process.exit(1);
});
