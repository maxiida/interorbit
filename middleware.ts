import { NextRequest, NextResponse } from 'next/server';

/**
 * Lightweight token check — only validates format/existence, not DB validity.
 * Full DB validation happens in getSession() on each page/API route.
 */
function isTokenPresent(request: NextRequest): boolean {
  // interorbit_token (username/password login). Validate FORMAT only — userId is a
  // string employee ID (may contain letters), so never coerce it to a number.
  // The full HMAC/expiry/DB check happens in getSession() on each route.
  const legacy = request.cookies.get('interorbit_token')?.value;
  if (legacy) {
    try {
      const decoded = Buffer.from(legacy, 'base64').toString();
      const parts = decoded.split(':');
      // Expected shape: `${userId}:${timestamp}:${hash}` with a non-empty userId.
      if (parts.length === 3 && parts[0]) return true;
    } catch {}
  }
  // Demo session cookie (demo accounts use interorbit_demo_session, not interorbit_token).
  if (request.cookies.get('interorbit_demo_session')?.value) return true;
  // Also accept NextAuth JWT cookie (Azure AD SSO path)
  const nextAuth =
    request.cookies.get('next-auth.session-token')?.value ||
    request.cookies.get('__Secure-next-auth.session-token')?.value;
  return !!nextAuth;
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const loggedIn = isTokenPresent(request);

  // Not logged in — redirect to login (protect all app routes)
  // Do NOT redirect logged-in users away from /login here — the middleware only
  // checks cookie format, not DB validity. A stale/invalid token would cause an
  // infinite loop: middleware→/ → page.tsx finds no user→/login → middleware→/ …
  // The LoginPage useEffect handles the "already logged in" redirect client-side.
  if (!loggedIn && pathname !== '/login') {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  return NextResponse.next();
}

export const config = {
  // Run on all routes except API routes, Next.js internals, and static assets
  matcher: ['/((?!api|_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)).*)'],
};
