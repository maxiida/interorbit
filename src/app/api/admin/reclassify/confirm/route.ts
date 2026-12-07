import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { decideReclassify } from '@/server/jobs/reclassifyAll';

// POST - answer a paused full reclassification: skip the failed region, or stop
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  const user = await getSession();
  if (user?.isMock) return demoSessionForbidden();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const decision = body.decision;
  if (decision !== 'skip' && decision !== 'abort') {
    return NextResponse.json({ error: 'decision must be skip or abort' }, { status: 400 });
  }
  if (!decideReclassify(decision)) {
    return NextResponse.json({ error: 'No job is waiting for confirmation' }, { status: 404 });
  }
  return NextResponse.json({ ok: true, decision });
}
