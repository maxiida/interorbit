import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { getReclassifyStatus, readLastReclassifyReport, startReclassifyAll } from '@/server/jobs/reclassifyAll';

export const dynamic = 'force-dynamic';

async function requireHq() {
  if (!USE_DB) return { error: dbUnavailable() };
  const user = await getSession();
  if (user?.isMock) return { error: demoSessionForbidden() };
  if (!user) return { error: NextResponse.json({ error: 'Not signed in' }, { status: 401 }) };
  if (user.role !== 'HQ') return { error: NextResponse.json({ error: 'Not allowed' }, { status: 403 }) };
  return { user };
}

// GET - status, progress of the current (or last) run, and the last saved report
export async function GET() {
  const { error } = await requireHq();
  if (error) return error;
  return NextResponse.json({ ...getReclassifyStatus(), lastReport: readLastReclassifyReport() });
}

// POST - start a full reclassification in the background
export async function POST(request: NextRequest) {
  const { user, error } = await requireHq();
  if (error) return error;

  const body = await request.json().catch(() => ({}));
  const concurrency = Math.min(Math.max(parseInt(body.concurrency ?? '10', 10) || 10, 1), 20);
  const sampleSize  = Math.min(Math.max(parseInt(body.sampleSize  ?? '20', 10) || 20, 5), 50);
  const skipSample  = body.skipSample === true;

  const started = startReclassifyAll({ concurrency, sampleSize, skipSample, triggeredBy: user.username || user.displayName });
  if (!started) {
    const { status } = getReclassifyStatus();
    return NextResponse.json(
      { error: `A job is already running (triggered by ${status.triggeredBy}, started at ${status.startedAt})` },
      { status: 409 },
    );
  }
  return NextResponse.json({ message: 'Job started', ...started, concurrency, sampleSize }, { status: 202 });
}
