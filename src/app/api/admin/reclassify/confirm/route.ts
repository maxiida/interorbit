import { NextRequest, NextResponse } from 'next/server';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';

const CONFIRM_FILE = path.join(process.cwd(), 'tmp', 'reclassify', 'confirm.json');

export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  const user = await getSession();
  if (USE_DB && user?.isMock) return demoSessionForbidden();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const decision = body.decision;
  if (decision !== 'skip' && decision !== 'abort') {
    return NextResponse.json({ error: 'decision must be skip or abort' }, { status: 400 });
  }

  if (!fs.existsSync(CONFIRM_FILE)) {
    return NextResponse.json({ error: 'No job is waiting for confirmation' }, { status: 404 });
  }

  // Write the decision; the script polls for it and deletes this file after reading
  fs.writeFileSync(CONFIRM_FILE, JSON.stringify({ decision }), 'utf-8');

  return NextResponse.json({ ok: true, decision });
}
