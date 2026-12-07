import * as fs from 'node:fs';
import * as path from 'node:path';
import prisma from '@/lib/prisma';
import {
  CLASSIFIABLE_RECORD_SELECT,
  classifyRecord,
  loadClassificationTargets,
  mapWithConcurrency,
  type ClassifiableRecord,
} from '@/server/ai/classification/recordClassifier';

/**
 * Daily classification backfill (scheduler, when SYNC_JOBS_ENABLED=true): classify relationships that are still
 * missing their category, government level or seniority, e.g. ones added while the AI provider was down.
 * A classified record always has all three, so it is never picked up again; one that fails is retried next day.
 */

/** Upper bound per run, so a large backlog is spread over several nights instead of one big provider bill. */
const MAX_RECORDS_PER_RUN = 2000;
const CONCURRENCY = 5;

export interface DailyClassifySummary {
  totalPending: number;
  totalClassified: number;
  totalFailed: number;
  /** Pending records left for later runs because of MAX_RECORDS_PER_RUN. */
  deferred: number;
  perRegion: { region: string; pending: number; classified: number; failed: number; ruleHit: number; aiCalled: number }[];
}

export async function runDailyClassifyBackfill(): Promise<DailyClassifySummary> {
  const where = {
    isDeleted: false,
    NOT: [{ city: '' }, { orgName: '' }],
    OR: [{ stakeholderType: '' }, { adminLevel: '' }, { titleLevel: '' }],
  };
  const totalPending = await prisma.prmRecord.count({ where });
  const records = totalPending === 0 ? [] : await prisma.prmRecord.findMany({
    where,
    select: CLASSIFIABLE_RECORD_SELECT,
    orderBy: { id: 'asc' },
    take: MAX_RECORDS_PER_RUN,
  }) as ClassifiableRecord[];

  const perRegion = new Map<string, DailyClassifySummary['perRegion'][number]>();
  const regionRow = (region: string) => {
    let row = perRegion.get(region);
    if (!row) {
      row = { region, pending: 0, classified: 0, failed: 0, ruleHit: 0, aiCalled: 0 };
      perRegion.set(region, row);
    }
    return row;
  };

  if (records.length) {
    const targets = await loadClassificationTargets(prisma);
    await mapWithConcurrency(records, CONCURRENCY, async (record) => {
      const row = regionRow(record.region || '(no region)');
      row.pending++;
      try {
        const outcome = await classifyRecord(prisma, record, targets, { write: true });
        if (outcome.usedAI) row.aiCalled++; else row.ruleHit++;
        if (outcome.ok) row.classified++; else row.failed++;
      } catch (error) {
        row.failed++;
        console.error(`[daily-classify] record ${record.id} failed:`, error instanceof Error ? error.message : error);
      }
    });
  }

  const rows = Array.from(perRegion.values()).sort((a, b) => a.region.localeCompare(b.region));
  const summary: DailyClassifySummary = {
    totalPending,
    totalClassified: rows.reduce((sum, row) => sum + row.classified, 0),
    totalFailed: rows.reduce((sum, row) => sum + row.failed, 0),
    deferred: Math.max(0, totalPending - records.length),
    perRegion: rows,
  };

  // Keep a copy next to the other job reports; failing to write it does not fail the run.
  try {
    const dir = path.join(process.cwd(), 'tmp', 'daily-classify-reports', `daily-classify-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf-8');
  } catch (error) {
    console.warn('[daily-classify] could not write the summary file:', error instanceof Error ? error.message : error);
  }
  return summary;
}
