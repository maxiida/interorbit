'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import {
  type MockRole,
  MOCK_ROLE_COOKIE,
  MOCK_ROLE_DEFAULT,
  MOCK_ROLES,
  MOCK_ROLE_LABELS,
  parseMockRole,
} from '@/lib/mockRole';

interface MockRoleContextType {
  mockRole: MockRole;
  mockRoleLabel: string;
  cycleMockRole: (dir: 'prev' | 'next') => void;
  /** Effective role for nav-item visibility (same as mockRole when USE_DB=false). */
  effectiveRole: string;
}

const MockRoleContext = createContext<MockRoleContextType>({
  mockRole: 'HQ',
  mockRoleLabel: 'HQ',
  cycleMockRole: () => {},
  effectiveRole: 'HQ',
});

export function useMockRole() {
  return useContext(MockRoleContext);
}

function readCookie(): MockRole {
  if (typeof document === 'undefined') return MOCK_ROLE_DEFAULT;
  const match = document.cookie.match(new RegExp(`(?:^|; )${MOCK_ROLE_COOKIE}=([^;]*)`));
  return parseMockRole(match ? decodeURIComponent(match[1]) : undefined);
}

function writeCookie(role: MockRole) {
  document.cookie = `${MOCK_ROLE_COOKIE}=${role}; path=/; max-age=86400; SameSite=Lax`;
}

const ROLE_TO_NAV: Record<MockRole, string> = {
  HQ: 'HQ',
  REGION: 'REGION',
  LOCAL: 'LOCAL',
};

export function MockRoleProvider({ children }: { children: React.ReactNode }) {
  const [mockRole, setMockRole] = useState<MockRole>(MOCK_ROLE_DEFAULT);
  const router = useRouter();

  const { user } = useAuth();

  // Hydrate from the cookie on mount and whenever the signed-in account changes (signing in as a
  // different demo account rewrites the cookie without remounting this provider).
  useEffect(() => {
    setMockRole(readCookie());
  }, [user?.username]);

  const cycleMockRole = useCallback(
    (dir: 'prev' | 'next') => {
      setMockRole(current => {
        const idx = MOCK_ROLES.indexOf(current);
        const next: MockRole =
          dir === 'next'
            ? MOCK_ROLES[(idx + 1) % MOCK_ROLES.length]
            : MOCK_ROLES[(idx - 1 + MOCK_ROLES.length) % MOCK_ROLES.length];
        writeCookie(next);
        // Force server-component re-render and data refetch.
        setTimeout(() => {
          router.refresh();
        }, 0);
        return next;
      });
    },
    [router],
  );

  return (
    <MockRoleContext.Provider
      value={{
        mockRole,
        mockRoleLabel: MOCK_ROLE_LABELS[mockRole],
        cycleMockRole,
        effectiveRole: ROLE_TO_NAV[mockRole],
      }}
    >
      {children}
    </MockRoleContext.Provider>
  );
}
