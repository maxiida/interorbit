import net from 'net';

/**
 * USE_DB controls whether Prisma / MySQL is accessed.
 *
 * USE_DB=true  => always use MySQL
 * USE_DB=false => always use mock/demo mode
 * USE_DB=auto or unset => in development, probe DATABASE_URL and switch automatically;
 *                         in production (NODE_ENV=production) always treated as true, never falling back to mock.
 */
const DB_PROBE_TIMEOUT_MS = 1200;
const DB_PROBE_INTERVAL_MS = 30_000;

const rawUseDb = (process.env.USE_DB || 'auto').trim().toLowerCase();

// Production never falls back to mock: a single hiccup in the auto probe (1.2s TCP timeout) would flip USE_DB to
// false, after which every endpoint would serve demo data to real signed-in users and silently drop writes in memory.
// Online, a 503 is better than fake data, so in production auto is always treated as true.
// Local development (NODE_ENV=development) keeps the automatic probe.
const isProduction = process.env.NODE_ENV === 'production';
const autoDetectDb = (rawUseDb === 'auto' || rawUseDb === '') && !isProduction;

export let USE_DB = rawUseDb === 'true' || (isProduction && rawUseDb !== 'false');
export const USE_DB_AUTO = autoDetectDb;

type GlobalWithDbProbe = typeof globalThis & {
  __interorbitDbProbeTimer?: NodeJS.Timeout;
};

function getDatabaseEndpoint(): { host: string; port: number } | null {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) return null;

  try {
    const parsed = new URL(databaseUrl);
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 3306,
    };
  } catch {
    return null;
  }
}

async function canReachDatabase(): Promise<boolean> {
  const endpoint = getDatabaseEndpoint();
  if (!endpoint || !endpoint.host || !Number.isFinite(endpoint.port)) return false;

  return new Promise((resolve) => {
    const socket = net.createConnection(endpoint);
    let settled = false;

    const finish = (reachable: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(reachable);
    };

    socket.setTimeout(DB_PROBE_TIMEOUT_MS);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

let pendingProbe: Promise<boolean> | null = null;

export async function refreshDbAvailability(): Promise<boolean> {
  if (!autoDetectDb) return USE_DB;

  if (!pendingProbe) {
    pendingProbe = canReachDatabase()
      .then((reachable) => {
        USE_DB = reachable;
        return USE_DB;
      })
      .finally(() => {
        pendingProbe = null;
      });
  }

  return pendingProbe;
}

if (autoDetectDb) {
  refreshDbAvailability().catch(() => {
    USE_DB = false;
  });

  const globalForProbe = globalThis as GlobalWithDbProbe;
  if (!globalForProbe.__interorbitDbProbeTimer) {
    globalForProbe.__interorbitDbProbeTimer = setInterval(() => {
      refreshDbAvailability().catch(() => {
        USE_DB = false;
      });
    }, DB_PROBE_INTERVAL_MS);
    globalForProbe.__interorbitDbProbeTimer.unref();
  }
}

/**
 * Demo accounts (isMock) must never read or write the real database.
 *
 * The rule is "isMock → endpoints return mock data only". Endpoints that have no mock branch
 * and can only refuse use this shared rejection response,
 * so a demo identity can never reach real data when USE_DB=true.
 */
export function demoSessionForbidden() {
  return Response.json(
    { error: 'Demo accounts cannot access real data. Please sign in with a regular account' },
    { status: 403 },
  );
}

/** Convenience: returns a 503 JSON response when the DB is unavailable. */
export function dbUnavailable() {
  return Response.json(
    { error: 'Database unavailable (offline development mode; USE_DB=auto switches automatically once the database is reachable)' },
    { status: 503 },
  );
}
