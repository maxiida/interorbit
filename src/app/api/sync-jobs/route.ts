import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';

// GET /api/sync-jobs?limit=20 - HQ lists recent sync runs
export async function GET(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

    const limit = Math.min(Number(request.nextUrl.searchParams.get('limit') ?? '20'), 100);
    const runs = await prisma.syncJobRun.findMany({
      orderBy: { startedAt: 'desc' },
      take: limit,
    });
    return NextResponse.json(runs);
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage('Query failed', error) }, { status: 500 });
  }
}
