import { NextRequest, NextResponse } from 'next/server';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';

const PROJECT_ROOT = process.cwd();
const TMP_DIR      = path.join(PROJECT_ROOT, 'tmp', 'reclassify');
const LOCK_FILE    = path.join(TMP_DIR, 'running.lock');
const PROGRESS_FILE = path.join(TMP_DIR, 'progress.jsonl');
const CONFIRM_FILE  = path.join(TMP_DIR, 'confirm.json');
const REPORTS_DIR  = path.join(PROJECT_ROOT, 'tmp', 'reclassify-reports');

function ensureTmpDir() {
  fs.mkdirSync(TMP_DIR, { recursive: true });
}

function isRunning(): { running: boolean; startedAt?: string; pid?: number; triggeredBy?: string } {
  try {
    if (!fs.existsSync(LOCK_FILE)) return { running: false };
    const data = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf-8'));
    try {
      process.kill(data.pid, 0);
      return { running: true, startedAt: data.startedAt, pid: data.pid, triggeredBy: data.triggeredBy };
    } catch {
      fs.unlinkSync(LOCK_FILE);
      return { running: false };
    }
  } catch {
    return { running: false };
  }
}

function readProgress() {
  try {
    if (!fs.existsSync(PROGRESS_FILE)) return [];
    return fs.readFileSync(PROGRESS_FILE, 'utf-8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

function getConfirmNeeded(): { waiting: boolean; region?: string; error?: string } | null {
  try {
    if (!fs.existsSync(CONFIRM_FILE)) return null;
    const data = JSON.parse(fs.readFileSync(CONFIRM_FILE, 'utf-8'));
    return data.waiting ? data : null;
  } catch {
    return null;
  }
}

function getLastReport() {
  try {
    if (!fs.existsSync(REPORTS_DIR)) return null;
    const runs = fs.readdirSync(REPORTS_DIR)
      .filter((d) => d.startsWith('reclassify-all-'))
      .sort().reverse();
    for (const run of runs) {
      const p = path.join(REPORTS_DIR, run, 'final-report.json');
      if (fs.existsSync(p)) {
        const report = JSON.parse(fs.readFileSync(p, 'utf-8'));
        return { runId: run, timestamp: report.timestamp, report };
      }
    }
  } catch { /* noop */ }
  return null;
}

// GET - get status + progress
export async function GET() {
  if (!USE_DB) return dbUnavailable();
  const user = await getSession();
  if (USE_DB && user?.isMock) return demoSessionForbidden();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

  return NextResponse.json({
    status: isRunning(),
    progress: readProgress(),
    confirmNeeded: getConfirmNeeded(),
    lastReport: getLastReport(),
  });
}

// POST - trigger a full reclassification
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  const user = await getSession();
  if (USE_DB && user?.isMock) return demoSessionForbidden();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

  const running = isRunning();
  if (running.running) {
    return NextResponse.json(
      { error: `A job is already running (triggered by ${running.triggeredBy} , started at ${running.startedAt})` },
      { status: 409 },
    );
  }

  const body = await request.json().catch(() => ({}));
  const concurrency = Math.min(Math.max(parseInt(body.concurrency ?? '10', 10) || 10, 1), 20);
  const sampleSize  = Math.min(Math.max(parseInt(body.sampleSize  ?? '20', 10) || 20, 5), 50);
  const skipSample  = body.skipSample === true;

  ensureTmpDir();

  // Clear the last progress but keep the old report
  if (fs.existsSync(PROGRESS_FILE)) fs.unlinkSync(PROGRESS_FILE);
  if (fs.existsSync(CONFIRM_FILE))  fs.unlinkSync(CONFIRM_FILE);

  const scriptPath = path.join(PROJECT_ROOT, 'scripts', 'reclassify-all.ts');
  const args = [
    '--import', 'tsx',
    scriptPath,
    `--concurrency=${concurrency}`,
    `--sample-size=${sampleSize}`,
    ...(skipSample ? ['--skip-sample'] : []),
  ];

  const child = spawn('node', args, {
    cwd: PROJECT_ROOT,
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      RECLASSIFY_PROGRESS_FILE: PROGRESS_FILE,
      RECLASSIFY_CONFIRM_FILE:  CONFIRM_FILE,
    },
  });

  child.unref();

  const lockData = {
    pid: child.pid,
    startedAt: new Date().toISOString(),
    triggeredBy: user.username,
    concurrency,
    sampleSize,
  };
  fs.writeFileSync(LOCK_FILE, JSON.stringify(lockData), 'utf-8');

  return NextResponse.json({ message: 'Job started', ...lockData }, { status: 202 });
}
