'use client';

import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useSession, signOut as nextAuthSignOut } from 'next-auth/react';
import { InlineLoadingState } from '@/components/StateDisplay';
import { clearNamespacedStorage } from '@/lib/storageNamespace';
import { normalizeRole } from '@/lib/userRole';
import { normalizeRegionName } from '@/lib/constants';

interface User {
  id: string;
  username: string;
  displayName: string;
  role: string;
  region: string;
  regionOverride?: string | null;
  effectiveRegion?: string;
  localOffice: string;
  currentOrgId?: number | null;
  isMock?: boolean;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  authChecked: boolean;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setAuthenticatedUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null, loading: true, authChecked: false, logout: async () => {}, refresh: async () => {}, setAuthenticatedUser: () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

function userFromNextAuthSession(session: ReturnType<typeof useSession>['data']): User | null {
  if (!session?.user) return null;
  const u = session.user as Record<string, any>;
  if (!u.username && !u.email) return null;
  const region = (u.region as string) ?? '';
  const regionOverride = (u.regionOverride as string | null | undefined) ?? null;
  const effectiveRegion = normalizeRegionName(regionOverride ?? region);
  return {
    id: u.id ? String(u.id) : '',
    username:       u.username    || u.email  || '',
    displayName:    u.displayName || u.name   || u.email || '',
    role:           normalizeRole(u.role),
    region,
    regionOverride,
    effectiveRegion,
    localOffice:    u.localOffice || '',
    isMock: false,
  };
}

interface Props {
  children: React.ReactNode;
  // Server-side pre-loaded session — eliminates client-side loading flash.
  // Passed from layout.tsx (server component) so the client starts initialized.
  initialUser: User | null;
}

export default function AuthProvider({ children, initialUser }: Props) {
  // Start with the server-provided value — no spinner on first render.
  const [legacyUser, setLegacyUser] = useState<User | null>(initialUser);
  const [legacyInitialized, setLegacyInitialized] = useState(true);

  const { data: nextAuthSession, status: nextAuthStatus } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const initRef = useRef(false);

  const ssoUser = userFromNextAuthSession(nextAuthSession);
  const user = legacyUser ?? (nextAuthStatus === 'authenticated' ? ssoUser : null);

  const nextAuthLoading = nextAuthStatus === 'loading';
  // If cookie auth already found a user, don't wait for NextAuth.
  const isInitialized = legacyInitialized && (legacyUser !== null || !nextAuthLoading);

  const fetchLegacyUser = useCallback(async () => {
    try {
      const res = await fetch('/api/local-auth');
      if (res.ok) {
        const data = await res.json();
        setLegacyUser(data.user ?? null);
      }
      // On non-ok (network hiccup, DB timeout) keep the existing user —
      // never clear a server-validated session due to a transient error.
      // Explicit logout calls setLegacyUser(null) directly.
    } catch {
      // keep existing user on network error
    } finally {
      setLegacyInitialized(true);
    }
  }, []);

  // Background re-validation — skipped when the layout already pre-loaded the
  // session server-side (initialUser !== null means the server just verified it).
  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    if (initialUser === null) {
      // Server confirmed no session — still run to catch NextAuth SSO path
      void fetchLegacyUser();
    }
    // If initialUser is a user object, trust the server; skip the fetch.
  }, [fetchLegacyUser, initialUser]);

  // Redirect to /login only after both auth sources are resolved and user is null.
  useEffect(() => {
    if (isInitialized && !user && pathname !== '/login') {
      router.push('/login');
    }
  }, [isInitialized, user, pathname, router]);

  const logout = async () => {
    clearNamespacedStorage();
    await fetch('/api/local-auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    });
    setLegacyUser(null);

    if (nextAuthStatus === 'authenticated') {
      await nextAuthSignOut({ callbackUrl: '/login' });
    } else {
      router.push('/login');
    }
  };

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/local-auth');
      if (res.ok) {
        const data = await res.json();
        setLegacyUser(data.user ?? null);
      } else if (res.status === 401) {
        setLegacyUser(null);
      }
    } catch {
      // keep existing user
    }
  }, []);

  const setAuthenticatedUser = useCallback((nextUser: User) => {
    setLegacyUser(nextUser);
    setLegacyInitialized(true);
  }, []);

  if (pathname === '/login') {
    return (
      <AuthContext.Provider value={{ user, loading: !isInitialized, authChecked: isInitialized, logout, refresh, setAuthenticatedUser }}>
        {children}
      </AuthContext.Provider>
    );
  }

  if (!isInitialized) {
    return <InlineLoadingState message="Loading…" minHeight="var(--app-viewport-height)" />;
  }

  if (!user) return null;

  return (
    <AuthContext.Provider value={{ user, loading: false, authChecked: true, logout, refresh, setAuthenticatedUser }}>
      {children}
    </AuthContext.Provider>
  );
}
