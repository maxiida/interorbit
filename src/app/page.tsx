import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { getSession } from '@/lib/auth'
import HQDashboard     from '@/components/dashboard/hq/HQDashboard'
import RegionDashboard from '@/components/dashboard/region/RegionDashboard'
import MADashboard     from '@/components/dashboard/ma/MADashboard'
import { resolveDashboardKind } from '@/lib/dashboard/access'
import { USE_DB } from '@/lib/db'
import { MOCK_ROLE_COOKIE, MOCK_ROLES, MOCK_SIM_REGION, type MockRole } from '@/lib/mockRole'

/**
 * Home page: a server component that routes to the right dashboard by role.
 * USE_DB=true:  HQ → HQ dashboard | REGION → region dashboard | LOCAL → local workspace
 * USE_DB=false or demo account: mock_role cookie decides which dashboard is shown
 */
export default async function HomePage() {
  const user = await getSession()
  if (!user) redirect('/login')

  // ── mock mode OR demo account: the mock_role cookie decides the dashboard ──
  if (!USE_DB || user.isMock) {
    const cookieStore = await cookies()
    const rawRole = cookieStore.get(MOCK_ROLE_COOKIE)?.value
    const mockRole: MockRole = (rawRole && MOCK_ROLES.includes(rawRole as MockRole))
      ? rawRole as MockRole
      : 'HQ'

    if (mockRole === 'HQ') {
      return <HQDashboard displayName={user.displayName} />
    }
    if (mockRole === 'REGION') {
      return <RegionDashboard region={MOCK_SIM_REGION} />
    }
    // LOCAL
    return (
      <MADashboard
        displayName={user.displayName}
        localOffice="California Region"
      />
    )
  }

  // ── Normal mode ────────────────────────────────────────────────
  const dashboardKind = resolveDashboardKind(user)

  if (dashboardKind === 'hq') {
    return <HQDashboard displayName={user.displayName} />
  }

  if (dashboardKind === 'region') {
    return (
      <RegionDashboard
        region={user.region || 'Unassigned'}
      />
    )
  }

  return (
    <MADashboard
      displayName={user.displayName}
      localOffice={user.localOffice || user.region || 'Unassigned org'}
    />
  )
}
