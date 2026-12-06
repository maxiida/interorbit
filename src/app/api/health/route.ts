import { NextResponse } from 'next/server';
import { USE_DB, USE_DB_AUTO } from '@/lib/db';

export const dynamic = 'force-dynamic';

// GET /api/health - K8s used by K8s probes and post-release checks; needs no sign-in
export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'interorbit-web',
    timestamp: new Date().toISOString(),
    dbMode: USE_DB ? 'db' : (USE_DB_AUTO ? 'auto-mock' : 'mock'),
  });
}
