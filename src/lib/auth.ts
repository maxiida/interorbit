import { cookies } from 'next/headers';
import { getServerSession } from 'next-auth';
import { cache } from 'react';
import { Prisma } from '@prisma/client';
import { authOptions } from '@/lib/authOptions';
import { findActiveUserByEntraIdentity } from '@/lib/authUserLookup';
import prisma from './prisma';
import { USE_DB } from './db';
import * as crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { resolveEntraIdentity } from './authIdentity';
import { isRegionRole, normalizeRole } from './userRole';
import { getRegionNameVariants, normalizeRegionName, HQ_REGION, isOwnHqRelation } from './constants';
import { isPlaceholderSecret, readServerSecret, refusesPlaceholderSecrets } from './serverSecret';

const BCRYPT_ROUNDS = 12;
const LEGACY_SESSION_CACHE_TTL_MS = 15_000;
const SESSION_SNAPSHOT_COOKIE = 'interorbit_session_snapshot';
const SESSION_SNAPSHOT_MAX_AGE_MS = 15 * 60 * 1000;
export const DEMO_SESSION_COOKIE = 'interorbit_demo_session';

type LegacySessionCacheEntry = {
  expiresAt: number;
  user: SessionUser;
};

type GlobalSessionCache = typeof globalThis & {
  __interorbitLegacySessionCache?: Map<string, LegacySessionCacheEntry>;
};

type SessionSnapshotPayload = {
  issuedAt: number;
  user: SessionUser;
};

/** Hash a new password with bcrypt (salted, slow). Used when setting passwords. */
export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_ROUNDS);
}

/** Legacy unsalted SHA-256 — kept ONLY to verify pre-bcrypt stored hashes. */
function legacySha256(password: string): string {
  return crypto.createHash('sha256').update(password).digest('hex');
}

/**
 * Verify a password against a stored hash.
 * Transparently supports legacy SHA-256 hashes and flags them for rehashing so
 * the caller can upgrade the stored value to bcrypt on a successful login.
 */
export function verifyPassword(
  password: string,
  storedHash: string,
): { ok: boolean; needsRehash: boolean } {
  if (!storedHash) return { ok: false, needsRehash: false };
  // bcrypt hashes start with $2a$ / $2b$ / $2y$
  if (storedHash.startsWith('$2')) {
    return { ok: bcrypt.compareSync(password, storedHash), needsRehash: false };
  }
  // Legacy 64-char hex SHA-256 — constant-time compare, flag for upgrade.
  const expected = legacySha256(password);
  const a = Buffer.from(storedHash);
  const b = Buffer.from(expected);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  return { ok, needsRehash: ok };
}

// Local username/password login token:base64(userId:timestamp:hmac)
const TOKEN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function getTokenSecret(): string {
  return readServerSecret(['INTERORBIT_TOKEN_SECRET', 'NEXTAUTH_SECRET']);
}

function signTokenPayload(userId: string, timestamp: string): string {
  return crypto.createHmac('sha256', getTokenSecret()).update(`${userId}:${timestamp}`).digest('hex');
}

export function generateToken(userId: string): string {
  const ts = Date.now().toString();
  const hash = signTokenPayload(userId, ts);
  return Buffer.from(`${userId}:${ts}:${hash}`).toString('base64');
}

export function parseToken(token: string): string | null {
  try {
    const decoded = Buffer.from(token, 'base64').toString();
    const parts = decoded.split(':');
    if (parts.length !== 3) return null;
    const [userId, timestamp, hash] = parts;
    const issuedAt = Number(timestamp);
    if (!userId || !Number.isFinite(issuedAt)) return null;
    if (issuedAt > Date.now() || Date.now() - issuedAt > TOKEN_MAX_AGE_MS) return null;

    const expected = signTokenPayload(userId, timestamp);
    const actualBuffer = Buffer.from(hash);
    const expectedBuffer = Buffer.from(expected);
    if (actualBuffer.length !== expectedBuffer.length) return null;
    if (!crypto.timingSafeEqual(actualBuffer, expectedBuffer)) return null;

    return userId;
  } catch {
    return null;
  }
}

export interface SessionUser {
  id: string;           // employee ID (users.id)
  username: string;
  displayName: string;
  role: string;         // HQ | REGION | LOCAL
  region: string;       // MDM synced from MDM
  regionOverride?: string | null;  // manually confirmed exception region
  effectiveRegion: string;         // = regionOverride ?? region(the single source of truth for permissions)
  localOffice: string;
  /** LOCAL the LOCAL user's current level-2 org ID (used for permissions) */
  currentOrgId?: number | null;
  /** True when logged in as a demo account — API routes serve mock data. */
  isMock?: boolean;
}

function signSessionSnapshot(payload: string): string {
  return crypto.createHmac('sha256', getTokenSecret()).update(`session:${payload}`).digest('hex');
}

function normalizeSessionUser<T extends SessionUser>(user: T): T {
  const rawEffectiveRegion = user.effectiveRegion || user.regionOverride || user.region || '';
  return {
    ...user,
    role: normalizeRole(user.role),
    effectiveRegion: normalizeRegionName(rawEffectiveRegion),
  };
}

export function serializeSessionSnapshot(user: SessionUser): string {
  const payload = Buffer.from(JSON.stringify({ issuedAt: Date.now(), user } satisfies SessionSnapshotPayload)).toString('base64url');
  return `${payload}.${signSessionSnapshot(payload)}`;
}

export function parseSessionSnapshot(raw: string | undefined): SessionUser | null {
  if (!raw) return null;

  try {
    const [payload, signature] = raw.split('.');
    if (!payload || !signature) return null;

    const expected = signSessionSnapshot(payload);
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (actualBuffer.length !== expectedBuffer.length) return null;
    if (!crypto.timingSafeEqual(actualBuffer, expectedBuffer)) return null;

    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString()) as SessionSnapshotPayload;
    if (!parsed?.user || !parsed.issuedAt) return null;
    if (Date.now() - parsed.issuedAt > SESSION_SNAPSHOT_MAX_AGE_MS) return null;

    return normalizeSessionUser(parsed.user);
  } catch {
    return null;
  }
}

// ── Demo session cookie ──────────────────────────────────────────────────────
// Must carry an HMAC signature. Plain base64 JSON would let anyone craft {"username":"x","role":"HQ"}
// and get an HQ identity; combined with an endpoint missing its isMock guard, that could read real data.
// Signed cookies cannot be forged; unsigned cookies are rejected, and signing in again fixes it.

function signDemoSession(payload: string): string {
  return crypto.createHmac('sha256', getTokenSecret()).update(`demo:${payload}`).digest('hex');
}

export function serializeDemoSession(user: SessionUser): string {
  const payload = Buffer.from(JSON.stringify(user)).toString('base64url');
  return `${payload}.${signDemoSession(payload)}`;
}

export function parseDemoSession(raw: string | undefined): SessionUser | null {
  if (!raw) return null;

  try {
    const [payload, signature] = raw.split('.');
    if (!payload || !signature) return null;

    const expected = signDemoSession(payload);
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (actualBuffer.length !== expectedBuffer.length) return null;
    if (!crypto.timingSafeEqual(actualBuffer, expectedBuffer)) return null;

    const demo = JSON.parse(Buffer.from(payload, 'base64url').toString()) as SessionUser;
    if (!demo?.username || !demo?.role) return null;

    return normalizeSessionUser({
      ...demo,
      effectiveRegion: demo.regionOverride ?? demo.region ?? '',
      isMock: true,
    });
  } catch {
    return null;
  }
}

function getLegacySessionCache() {
  const globalForSessionCache = globalThis as GlobalSessionCache;
  if (!globalForSessionCache.__interorbitLegacySessionCache) {
    globalForSessionCache.__interorbitLegacySessionCache = new Map<string, LegacySessionCacheEntry>();
  }
  return globalForSessionCache.__interorbitLegacySessionCache;
}

function readCachedLegacySession(token: string) {
  const entry = getLegacySessionCache().get(token);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    getLegacySessionCache().delete(token);
    return null;
  }
  return normalizeSessionUser(entry.user);
}

function writeCachedLegacySession(token: string, user: SessionUser) {
  getLegacySessionCache().set(token, {
    user,
    expiresAt: Date.now() + LEGACY_SESSION_CACHE_TTL_MS,
  });
}

async function loadSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const legacyToken = cookieStore.get('interorbit_token')?.value;
  const snapshotUser = parseSessionSnapshot(cookieStore.get(SESSION_SNAPSHOT_COOKIE)?.value);

  // ── interorbit_token (username/password login against DB) ──────────────────────
  if (USE_DB) {
    try {
      if (legacyToken) {
        const userId = parseToken(legacyToken);
        if (userId) {
          const cachedUser = readCachedLegacySession(legacyToken);
          if (cachedUser) return cachedUser;

          const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { id: true, username: true, displayName: true, role: true, region: true, regionOverride: true, localOffice: true, isActive: true, currentOrgId: true },
          });
          if (user?.isActive) {
            const sessionUser = normalizeSessionUser({ ...user, effectiveRegion: user.regionOverride ?? user.region });
            writeCachedLegacySession(legacyToken, sessionUser);
            return sessionUser;
          }
        }
      }
    } catch (error) {
      if (legacyToken) {
        const cachedUser = readCachedLegacySession(legacyToken);
        if (cachedUser) {
          console.warn('getSession interorbit_token lookup failed, using cached session:', error);
          return cachedUser;
        }
      }
      if (snapshotUser && (!legacyToken || snapshotUser.id === parseToken(legacyToken))) {
        console.warn('getSession interorbit_token lookup failed, using signed snapshot:', error);
        return snapshotUser;
      }
      console.error('getSession interorbit_token lookup failed:', error);
    }
  }

  // ── Azure AD SSO (NextAuth JWT) ─────────────────────────────────────────
  // A placeholder NEXTAUTH_SECRET would let anyone sign a JWT for any email, so no SSO session is trusted then.
  if (refusesPlaceholderSecrets() && isPlaceholderSecret(process.env.NEXTAUTH_SECRET)) {
    console.error('NEXTAUTH_SECRET is still the example placeholder; SSO sessions are ignored until it is changed');
  } else {
    try {
      const nextAuth = await getServerSession(authOptions);
      if (nextAuth?.user) {
        const u = nextAuth.user as Record<string, any>;

        const identity = resolveEntraIdentity({
          email: typeof u.email === 'string' ? u.email : null,
          preferred_username: typeof u.username === 'string' ? u.username : null,
        });
        if (identity.raw || identity.account) {
          if (USE_DB) {
            const dbUser = await findActiveUserByEntraIdentity({
              email: identity.raw,
              preferred_username: identity.account,
            }, {
              id: true,
              username: true,
              displayName: true,
              role: true,
              region: true,
              regionOverride: true,
              localOffice: true,
              currentOrgId: true,
            });
            if (!dbUser) return null;
            return normalizeSessionUser({ ...dbUser, effectiveRegion: dbUser.regionOverride ?? dbUser.region });
          }
          // Offline mode (USE_DB=false): allow a synthetic session for local development
          const offlineRegion = (u.region as string) ?? '';
          const offlineOverride = (u.regionOverride as string | null | undefined) ?? null;
          return normalizeSessionUser({
            id: u.id || 'DEMO',
            username: identity.account || '',
            displayName: (u.displayName as string) || (u.name as string) || identity.account || '',
            role:        normalizeRole(u.role as string),
            region:      offlineRegion,
            regionOverride: offlineOverride,
            effectiveRegion: offlineOverride ?? offlineRegion,
            localOffice: (u.localOffice as string) || '',
          });
        }
      }
    } catch (error) {
      console.error('getSession next-auth lookup failed:', error);
    }
  }

  // ── Demo session only accepts cookies with a valid signature; isMock=true makes endpoints return mock data only ──
  // Demo accounts exist only in demo mode, so a demo cookie means nothing once a database is in use.
  if (!USE_DB) {
    const demo = parseDemoSession(cookieStore.get(DEMO_SESSION_COOKIE)?.value);
    if (demo) return demo;
  }

  return null;
}

const getSessionCached = cache(loadSession);

export async function getSession(): Promise<SessionUser | null> {
  return getSessionCached();
}

// Build the permission filter
// LOCAL: filter by owning level-2 org (ownerOrgId = user.currentOrgId)
export async function buildPermissionFilter(user: SessionUser): Promise<any> {
  if (user.role === 'HQ') return {};
  if (isRegionRole(user.role)) return { region: { in: getRegionNameVariants(user.effectiveRegion) } };

  // LOCAL: see every relationship under this level-2 org
  if (user.currentOrgId == null) return { id: -1 };
  return { ownerOrgId: user.currentOrgId };
}

/** @deprecated Transitional use by delete-request / transfer-request only; should later move to ownerOrgId */
export async function getRecordIdsForLocalUser(
  uid: string,
  region: string,
): Promise<number[]> {
  const regionValues = getRegionNameVariants(region);
  if (regionValues.length === 0) return [];
  const rows = await prisma.$queryRaw<{ id: number }[]>`
    SELECT DISTINCT id FROM prm_records
    WHERE isDeleted = 0
      AND region IN (${Prisma.join(regionValues)})
      AND (
        FIND_IN_SET(${uid}, MaintainerID) > 0
        OR FIND_IN_SET(${uid}, FillerID) > 0
      )
  `;
  return rows.map((r) => Number(r.id));
}

// ── Personal view of HQ relationships ────────────────────────────────────────────────────────
// Relationships under HQ (treated as a special region) are maintained by people from many regions, so "who sees which one" is decided by the
// owner/filler on the relationship, not by the region the account belongs to.
//
// The filter is self-scoped: whoever calls it, it can only return "HQ relationships the user owns or filled",
// so it widens no other permission. It is deliberately not a top-level OR: some call sites assign where.OR,
// top-level OR which would overwrite it entirely and silently drop the permission check.
export { HQ_REGION };

/** Match one employee ID within a comma-separated ID list (so contains does not match "123" to "1234") */
function matchUidInCsvField(field: 'maintainer' | 'filler', uid: string) {
  return [
    { [field]: uid },
    { [field]: { startsWith: `${uid},` } },
    { [field]: { endsWith: `,${uid}` } },
    { [field]: { contains: `,${uid},` } },
  ];
}

/** Region = HQ and the user is owner or filler (old data may store an employee ID or a domain account, so both are matched) */
export function buildHqPersonalFilter(user: SessionUser): Prisma.PrmRecordWhereInput {
  const identifiers = Array.from(
    new Set([user.id, user.username].map((value) => (value || '').trim()).filter(Boolean)),
  );
  if (!identifiers.length) return { id: -1 };
  const personMatches = identifiers.flatMap((uid) => [
    ...matchUidInCsvField('maintainer', uid),
    ...matchUidInCsvField('filler', uid),
  ]);
  return {
    region: { in: getRegionNameVariants(HQ_REGION) },
    AND: [{ OR: personMatches }],
  };
}

/**
 * Whether the user is an owner/filler of this HQ relationship.
 * HQ relationships have no approving region (region admins cannot approve them and HQ does not take part), so the rule is "whoever owns it edits it directly":
 * owners/fillers may bypass the LOCAL write block and the cross-region check to edit directly; the region field is still HQ-only.
 * People identifiers in old data may be an employee ID or a domain account, so both are tried.
 */
export function isOwnHqRecord(
  user: SessionUser,
  record: { region?: string | null; maintainer?: string | null; filler?: string | null },
): boolean {
  return isOwnHqRelation(record, [user.id, user.username]);
}

/**
 * Single-relationship access check: the usual permission scope ∪ HQ relationships the user owns.
 * Only used for "view / edit / interactions"; deleting a relationship does not go through here (regions cannot delete HQ relationships).
 */
export async function buildRecordAccessFilter(user: SessionUser): Promise<any> {
  const base = await buildPermissionFilter(user);
  if (user.role === 'HQ') return base;
  return { OR: [base, buildHqPersonalFilter(user)] };
}
