import type { NextRequest } from 'next/server';
import { MOCK_ROLE_COOKIE, MOCK_SIM_REGION, parseMockRole } from '@/lib/mockRole';

/** Demo sessions switch role with a cookie; real sessions use their own role. */
export function effectiveRole(session: { role: string; isMock?: boolean }, request?: NextRequest) {
  if (!session.isMock || !request) return session.role;
  return parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
}

export const mockRegion = (session: { effectiveRegion?: string; isMock?: boolean }) =>
  session.isMock ? MOCK_SIM_REGION : session.effectiveRegion || '';
