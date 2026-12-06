export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.SYNC_JOBS_ENABLED === 'true') {
    const { initScheduler } = await import('./server/jobs/scheduler');
    initScheduler();
  }
}
