import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashPassword, verifyPassword, generateToken, getSession, serializeSessionSnapshot, serializeDemoSession, type SessionUser } from '@/lib/auth';
import { refreshDbAvailability, USE_DB, USE_DB_AUTO } from '@/lib/db';
import { nowLocal } from '@/lib/appTime';
import { loginKey, accountLoginKey, checkLoginAllowed, recordLoginFailure, recordLoginSuccess, MAX_ACCOUNT_FAILS } from '@/lib/loginRateLimit';
import { normalizeRole } from '@/lib/userRole';
import { normalizeRegionName } from '@/lib/constants';
import { DEMO_USERS } from '@/lib/demoUsers';


const DEMO_COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 days
const SESSION_SNAPSHOT_COOKIE = 'interorbit_session_snapshot';
const SESSION_SNAPSHOT_MAX_AGE = 15 * 60; // 15 minutes
const NEXTAUTH_COOKIE_PREFIXES = ['next-auth.', '__Secure-next-auth.', '__Host-next-auth.'];
const MAX_USERNAME_LENGTH = 128;
const MAX_PASSWORD_LENGTH = 256;

/** Session cookies get the Secure flag whenever the site is served over HTTPS (directly or behind a proxy). */
function isHttps(request: NextRequest): boolean {
  const forwarded = request.headers.get('x-forwarded-proto')?.split(',')[0].trim().toLowerCase();
  return (forwarded || request.nextUrl.protocol.replace(':', '')) === 'https';
}

/**
 * Address for the per-IP throttle. The right-most X-Forwarded-For entry is the one added by the proxy
 * closest to the app; the left-most is whatever the client sent. The per-account counter does not depend
 * on this, so a forged header cannot lift the limit on any one account.
 */
function clientIp(request: NextRequest): string {
  const forwarded = (request.headers.get('x-forwarded-for') || '').split(',').map((part) => part.trim()).filter(Boolean);
  return forwarded[forwarded.length - 1] || request.headers.get('x-real-ip') || 'unknown';
}

// Compared against when the account is unknown or has no password, so every failure takes as long as a real check.
let dummyHash: string | null = null;
function burnPasswordCheck(password: string) {
  dummyHash ??= hashPassword(randomUUID());
  verifyPassword(password, dummyHash);
}

function clearCookie(res: NextResponse, name: string) {
  res.cookies.set(name, '', {
    httpOnly: true,
    maxAge: 0,
    path: '/',
    sameSite: 'lax',
    secure: name.startsWith('__Secure-') || name.startsWith('__Host-'),
  });
}

function clearNextAuthCookies(request: NextRequest, res: NextResponse) {
  const names = new Set<string>([
    'next-auth.session-token',
    '__Secure-next-auth.session-token',
    'next-auth.callback-url',
    '__Secure-next-auth.callback-url',
    'next-auth.csrf-token',
    '__Host-next-auth.csrf-token',
    'next-auth.pkce.code_verifier',
    '__Secure-next-auth.pkce.code_verifier',
    'next-auth.state',
    '__Secure-next-auth.state',
    'next-auth.nonce',
    '__Secure-next-auth.nonce',
  ]);

  for (const cookie of request.cookies.getAll()) {
    if (NEXTAUTH_COOKIE_PREFIXES.some((prefix) => cookie.name.startsWith(prefix))) {
      names.add(cookie.name);
    }
  }

  for (const name of names) {
    clearCookie(res, name);
  }
}

function setDemoSession(res: NextResponse, secure: boolean, username: string, displayName: string, role: string, region: string, localOffice = '') {
  // Issue a signed token: the payload shape is unchanged, it just carries an HMAC suffix so it cannot be forged.
  const payload = serializeDemoSession(
    { id: 0, username, displayName, role, region, localOffice } as unknown as SessionUser,
  );
  res.cookies.set('interorbit_demo_session', payload, {
    httpOnly: true,
    path: '/',
    maxAge: DEMO_COOKIE_MAX_AGE,
    sameSite: 'lax',
    secure,
  });
}

// POST /api/local-auth - local username/password sign-in
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action : '';
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const secure = isHttps(request);

    if (action === 'prepare-aad-login') {
      const res = NextResponse.json({ message: 'Cleared the old session cookie before SSO sign-in' });
      clearCookie(res, 'interorbit_token');
      clearCookie(res, SESSION_SNAPSHOT_COOKIE);
      clearCookie(res, 'interorbit_demo_session');
      clearCookie(res, 'mock_role');
      clearNextAuthCookies(request, res);
      return res;
    }

    // Sign out - always allowed even without DB
    if (action === 'logout') {
      const res = NextResponse.json({ message: 'Signed out' });
      clearCookie(res, 'interorbit_token');
      clearCookie(res, SESSION_SNAPSHOT_COOKIE);
      clearCookie(res, 'interorbit_demo_session');
      clearCookie(res, 'mock_role');
      clearNextAuthCookies(request, res);
      return res;
    }

    if (!username || !password) {
      return NextResponse.json({ error: 'Enter your username and password' }, { status: 400 });
    }
    if (username.length > MAX_USERNAME_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      return NextResponse.json({ error: 'Incorrect username or password' }, { status: 401 });
    }

    if (USE_DB_AUTO) {
      await refreshDbAvailability();
    }

    // Brute-force throttling: count by IP + username and by username alone, lock out above the threshold.
    // The demo accounts have a published password, so they get no per-account lock anyone could trip.
    const rlKey = loginKey(clientIp(request), username);
    const accountKey = USE_DB ? accountLoginKey(username) : null;
    const gate = [rlKey, accountKey].filter((key): key is string => Boolean(key))
      .map((key) => checkLoginAllowed(key))
      .find((g) => !g.allowed);
    if (gate) {
      return NextResponse.json(
        { error: `Too many sign-in attempts. Try again in ${gate.retryAfterSec} seconds` },
        { status: 429, headers: { 'Retry-After': String(gate.retryAfterSec) } },
      );
    }
    // Every failure gets the same answer, so the response never tells whether an account exists,
    // is deactivated, or signs in with SSO only.
    const rejectSignIn = () => {
      recordLoginFailure(rlKey);
      if (accountKey) recordLoginFailure(accountKey, MAX_ACCOUNT_FAILS);
      return NextResponse.json({ error: 'Incorrect username or password' }, { status: 401 });
    };

    // Demo accounts: only in demo mode (no database), matching /api/login-options.
    // With a real database they would be a public HQ-level sign-in with a known password.
    const demoUser = USE_DB || !Object.prototype.hasOwnProperty.call(DEMO_USERS, username) ? undefined : DEMO_USERS[username];
    if (demoUser && password === demoUser.password) {
      const res = NextResponse.json({
        user: { id: 0, username, displayName: demoUser.displayName, role: demoUser.role, region: demoUser.region, localOffice: demoUser.localOffice, isMock: true },
      });
      clearCookie(res, 'interorbit_token');
      clearCookie(res, SESSION_SNAPSHOT_COOKIE);
      clearNextAuthCookies(request, res);
      setDemoSession(res, secure, username, demoUser.displayName, demoUser.role, demoUser.region, demoUser.localOffice);
      res.cookies.set('mock_role', demoUser.mockRole, { path: '/', maxAge: DEMO_COOKIE_MAX_AGE, sameSite: 'lax', secure });
      return res;
    }
    if (!USE_DB) return rejectSignIn();

    // passwordHash null means the account can only sign in with SSO (the default for LOCAL accounts)
    const user = await prisma.user.findUnique({ where: { username } });
    if (!user || !user.passwordHash) {
      burnPasswordCheck(password);
      return rejectSignIn();
    }

    const { ok: passwordOk, needsRehash } = verifyPassword(password, user.passwordHash);
    if (!passwordOk) return rejectSignIn();
    // Only someone who knows the password learns that the account is deactivated.
    if (!user.isActive) {
      return NextResponse.json({ error: 'This account has been disabled' }, { status: 403 });
    }
    recordLoginSuccess(rlKey);
    if (accountKey) recordLoginSuccess(accountKey);
    // After a legacy SHA-256 password checks out, upgrade it to bcrypt transparently (without blocking the response)
    if (needsRehash && USE_DB) {
      const upgraded = hashPassword(password);
      prisma.user.update({ where: { id: user.id }, data: { passwordHash: upgraded } }).catch(() => {});
    }

    // After a successful sign-in, update the last sign-in time asynchronously (without blocking the response)
    if (USE_DB) {
      prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: nowLocal() },
      }).catch(() => {});
    }

    const sessionUser = {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: normalizeRole(user.role),
      region: user.region,
      regionOverride: user.regionOverride,
      effectiveRegion: normalizeRegionName(user.regionOverride ?? user.region),
      localOffice: user.localOffice,
      currentOrgId: user.currentOrgId,
    };

    const res = NextResponse.json({ user: sessionUser });

    res.cookies.set('interorbit_token', generateToken(user.id), {
      httpOnly: true,
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
      sameSite: 'lax',
      secure,
    });
    res.cookies.set(SESSION_SNAPSHOT_COOKIE, serializeSessionSnapshot(sessionUser), {
      httpOnly: true,
      path: '/',
      maxAge: SESSION_SNAPSHOT_MAX_AGE,
      sameSite: 'lax',
      secure,
    });
    clearCookie(res, 'interorbit_demo_session');
    clearCookie(res, 'mock_role');
    clearNextAuthCookies(request, res);

    return res;
  } catch (error) {
    console.error('Sign-in failed:', error);
    return NextResponse.json({ error: 'Sign-in failed. Please try again' }, { status: 500 });
  }
}

// GET /api/local-auth - get the signed-in user
export async function GET() {
  const user = await getSession();
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  return NextResponse.json({ user });
}
