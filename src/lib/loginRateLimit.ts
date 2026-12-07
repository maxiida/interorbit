/**
 * In-memory brute-force throttle for the password login endpoint.
 *
 * Keyed by `${ip}:${username}`, plus one counter per account. After MAX_FAILS failed attempts
 * within WINDOW_MS (MAX_ACCOUNT_FAILS for the account counter) the key is locked for BLOCK_MS.
 * A successful login clears the counters.
 *
 * NOTE: state is per-process. For a multi-instance deployment move this to a
 * shared store (Redis). It is still a meaningful first line of defense per node.
 */
const WINDOW_MS = 15 * 60 * 1000; // failures counted within this window
const MAX_FAILS = 5;              // allowed failures before lockout
const BLOCK_MS = 15 * 60 * 1000;  // lockout duration once tripped
// Per-account ceiling across all addresses: client IP headers can be forged when nothing in front of the
// app overwrites them, so the per-IP key alone does not stop a brute force on one account.
export const MAX_ACCOUNT_FAILS = 20;

interface Entry {
  fails: number;
  firstFailAt: number;
  blockedUntil: number;
}

const attempts = new Map<string, Entry>();

function now(): number {
  return Date.now();
}

/** Opportunistically drop stale entries so the map can't grow unbounded. */
function sweep(): void {
  const t = now();
  attempts.forEach((e, key) => {
    if (e.blockedUntil < t && t - e.firstFailAt > WINDOW_MS) attempts.delete(key);
  });
}

export function loginKey(ip: string, username: string): string {
  return `${ip}:${(username || '').toLowerCase()}`;
}

/** Key for the per-account counter (any address). */
export function accountLoginKey(username: string): string {
  return `account|${(username || '').toLowerCase()}`;
}

/** Returns whether a login attempt is currently allowed for this key. */
export function checkLoginAllowed(key: string): { allowed: boolean; retryAfterSec: number } {
  const e = attempts.get(key);
  if (!e) return { allowed: true, retryAfterSec: 0 };
  const t = now();
  if (e.blockedUntil > t) {
    return { allowed: false, retryAfterSec: Math.ceil((e.blockedUntil - t) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

/** Record a failed attempt; trips the lockout once `maxFails` (default MAX_FAILS) is reached. */
export function recordLoginFailure(key: string, maxFails = MAX_FAILS): void {
  if (attempts.size > 10_000) sweep();
  const t = now();
  const e = attempts.get(key);
  if (!e || t - e.firstFailAt > WINDOW_MS) {
    attempts.set(key, { fails: 1, firstFailAt: t, blockedUntil: 0 });
    return;
  }
  e.fails += 1;
  if (e.fails >= maxFails) e.blockedUntil = t + BLOCK_MS;
}

/** Clear all failure state for this key after a successful login. */
export function recordLoginSuccess(key: string): void {
  attempts.delete(key);
}
