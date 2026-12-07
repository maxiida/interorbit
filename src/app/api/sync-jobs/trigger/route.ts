import { NextRequest, NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/apiErrors';
import { getSession } from '@/lib/auth';
import { USE_DB, dbUnavailable, demoSessionForbidden } from '@/lib/db';
import { runSingleJob, runAllJobsManual } from '@/server/jobs/scheduler';

const JOB_NAMES: Record<string, string> = {
  users: 'sync_users',
  orgs: 'sync_orgs',
  'org-region-mappings': 'sync_org_region_mappings',
};

// POST /api/sync-jobs/trigger - HQ manually triggers a sync job
// body: { job: 'users' | 'orgs' | 'org-region-mappings' | 'all' }
export async function POST(request: NextRequest) {
  if (!USE_DB) return dbUnavailable();
  try {
    const user = await getSession();
    if (USE_DB && user?.isMock) return demoSessionForbidden();
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    if (user.role !== 'HQ') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });

    const { job } = await request.json();
    if (!job) return NextResponse.json({ error: 'Missing job parameter' }, { status: 400 });

    if (job === 'all') {
      let runIds: number[] = [];
      void (async () => {
        try {
          runIds = await runAllJobsManual();
        } catch (err) {
          console.error('[trigger/all]', err instanceof Error ? err.message : err);
        }
      })();
      return NextResponse.json({ message: 'All jobs triggered', job: 'all' }, { status: 202 });
    }

    const jobName = JOB_NAMES[job];
    if (!jobName) {
      return NextResponse.json(
        { error: `Unknown job; valid values: ${Object.keys(JOB_NAMES).join(', ')}, all` },
        { status: 400 },
      );
    }

    let runId = -1;
    void (async () => {
      try {
        runId = await runSingleJob(jobName);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('Advisory lock')) {
          console.warn(`[trigger] ${jobName} skipped because it is locked: ${msg}`);
        } else {
          console.error(`[trigger] ${jobName}: ${msg}`);
        }
      }
    })();

    return NextResponse.json({ message: `Job ${job} triggered`, job, jobName }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage('Trigger failed', error) }, { status: 500 });
  }
}
