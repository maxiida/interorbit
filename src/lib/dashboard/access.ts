import type { SessionUser } from '@/lib/auth'
import { isRegionRole } from '@/lib/userRole'

type MinimalUser = Pick<SessionUser, 'role'>

export function canAccessHQDashboard(user?: MinimalUser | null) {
  return user?.role === 'HQ' || isRegionRole(user?.role)
}

export function resolveDashboardKind(user: SessionUser) {
  if (user.role === 'HQ') return 'hq' as const
  if (isRegionRole(user.role)) return 'region' as const
  return 'ma' as const
}

export function resolveDashboardLabel(user: MinimalUser) {
  if (user.role === 'HQ') return 'HQ dashboard'
  if (isRegionRole(user.role)) return 'Region dashboard'
  return 'Org dashboard'
}
