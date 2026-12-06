import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashPassword, verifyPassword, generateToken, getSession, serializeSessionSnapshot, serializeDemoSession, type SessionUser } from '@/lib/auth';
import { refreshDbAvailability, USE_DB, USE_DB_AUTO } from '@/lib/db';
import { nowLocal } from '@/lib/appTime';
import { loginKey, checkLoginAllowed, recordLoginFailure, recordLoginSuccess } from '@/lib/loginRateLimit';
import { normalizeRole } from '@/lib/userRole';
import { normalizeRegionName } from '@/lib/constants';
import { DEMO_USERS } from '@/lib/demoUsers';


const DEMO_COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 days
const SESSION_SNAPSHOT_COOKIE = 'interorbit_session_snapshot';
const SESSION_SNAPSHOT_MAX_AGE = 15 * 60; // 15 minutes
const NEXTAUTH_COOKIE_PREFIXES = ['next-auth.', '__Secure-next-auth.', '__Host-next-auth.'];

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

function setDemoSession(res: NextResponse, username: string, displayName: string, role: string, region: string, localOffice = '') {
  // Issue a signed token: the payload shape is unchanged, it just carries an HMAC suffix so it cannot be forged.
  const payload = serializeDemoSession(
    { id: 0, username, displayName, role, region, localOffice } as unknown as SessionUser,
  );
  res.cookies.set('interorbit_demo_session', payload, {
    httpOnly: true,
    path: '/',
    maxAge: DEMO_COOKIE_MAX_AGE,
    sameSite: 'lax',
  });
}

// POST /api/local-auth - local username/password sign-in
export async function POST(request: NextRequest) {
  try {
    const { username, password, action } = await request.json();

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

    if (USE_DB_AUTO) {
      await refreshDbAvailability();
    }

    // Brute-force throttling: count by IP + username, lock out above the threshold
    const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
      || request.headers.get('x-real-ip')
      || 'unknown';
    const rlKey = loginKey(ip, String(username));
    const gate = checkLoginAllowed(rlKey);
    if (!gate.allowed) {
      return NextResponse.json(
        { error: `Too many sign-in attempts. Try again in ${gate.retryAfterSec} seconds` },
        { status: 429, headers: { 'Retry-After': String(gate.retryAfterSec) } },
      );
    }

    // Demo accounts: only in demo mode (no database), matching /api/login-options.
    // With a real database they would be a public HQ-level sign-in with a known password.
    const demoUser = USE_DB ? undefined : DEMO_USERS[username as string];
    if (demoUser && password === demoUser.password) {
      const res = NextResponse.json({
        user: { id: 0, username, displayName: demoUser.displayName, role: demoUser.role, region: demoUser.region, localOffice: demoUser.localOffice, isMock: true },
      });
      clearCookie(res, 'interorbit_token');
      clearCookie(res, SESSION_SNAPSHOT_COOKIE);
      clearNextAuthCookies(request, res);
      setDemoSession(res, username, demoUser.displayName, demoUser.role, demoUser.region, demoUser.localOffice);
      res.cookies.set('mock_role', demoUser.mockRole, { path: '/', maxAge: DEMO_COOKIE_MAX_AGE, sameSite: 'lax' });
      return res;
    }
    if (!USE_DB) {
      recordLoginFailure(rlKey);
      return NextResponse.json({ error: 'Incorrect username or password' }, { status: 401 });
    }

    // Sign-in check order: find user → isActive → passwordHash not empty → compare password
    const user = await prisma.user.findUnique({ where: { username } });
    if (!user) {
      recordLoginFailure(rlKey);
      return NextResponse.json({ error: 'Incorrect username or password' }, { status: 401 });
    }

    if (!user.isActive) {
      return NextResponse.json({ error: 'This account has been disabled' }, { status: 403 });
    }

    // passwordHash null means the account can only sign in with SSO (the default for LOCAL accounts)
    if (!user.passwordHash) {
      return NextResponse.json({ error: 'This account does not support password sign-in. Please use SSO' }, { status: 401 });
    }

    const { ok: passwordOk, needsRehash } = verifyPassword(password, user.passwordHash);
    if (!passwordOk) {
      recordLoginFailure(rlKey);
      return NextResponse.json({ error: 'Incorrect username or password' }, { status: 401 });
    }
    recordLoginSuccess(rlKey);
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
    });
    res.cookies.set(SESSION_SNAPSHOT_COOKIE, serializeSessionSnapshot(sessionUser), {
      httpOnly: true,
      path: '/',
      maxAge: SESSION_SNAPSHOT_MAX_AGE,
      sameSite: 'lax',
    });
    clearCookie(res, 'interorbit_demo_session');
    clearCookie(res, 'mock_role');
    clearNextAuthCookies(request, res);

    return res;
  } catch (error) {
    console.error('Sign-in failed:', error);
    return NextResponse.json({ error: 'Sign-in failed: ' + (error instanceof Error ? error.message : String(error)) }, { status: 500 });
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
