import type { SessionUser } from '@/lib/auth';

/**
 * Per-account throttle for the endpoints that call the AI provider, so one account (or the shared
 * accounts of the public demo) cannot run up the provider bill. State is per process, like the
 * sign-in throttle.
 */
const WINDOW_MS = 5 * 60 * 1000;
const MAX_REQUESTS = 40;

const hits = new Map<string, number[]>();

function sweep(now: number) {
  hits.forEach((times, key) => {
    if (!times.length || now - times[times.length - 1] > WINDOW_MS) hits.delete(key);
  });
}

/** Counts one AI request for this user; `allowed: false` once the window's quota is used up. */
export function takeAiRequest(user: Pick<SessionUser, 'id' | 'username'>): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (hits.size > 10_000) sweep(now);
  const key = String(user.id || user.username || 'anonymous');
  const recent = (hits.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_REQUESTS) {
    hits.set(key, recent);
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((recent[0] + WINDOW_MS - now) / 1000)) };
  }
  recent.push(now);
  hits.set(key, recent);
  return { allowed: true, retryAfterSec: 0 };
}

export function aiRateLimitedResponse(retryAfterSec: number): Response {
  return new Response(JSON.stringify({ error: `Too many AI requests. Try again in ${retryAfterSec} seconds` }), {
    status: 429,
    headers: { 'Content-Type': 'application/json', 'Retry-After': String(retryAfterSec) },
  });
}
