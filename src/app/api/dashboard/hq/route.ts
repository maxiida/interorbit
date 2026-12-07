import { NextRequest, NextResponse } from 'next/server'
import { publicErrorMessage } from '@/lib/apiErrors'
import { getSession } from '@/lib/auth'
import { canAccessHQDashboard } from '@/lib/dashboard/access'
import { buildHQDashboardData } from '@/lib/dashboard/hqDashboard'
import { USE_DB } from '@/lib/db'
import { MOCK_HQ_DATA } from '@/lib/mock/dashboardData'
import { MOCK_ROLE_COOKIE, parseMockRole } from '@/lib/mockRole'
import { isRegionRole } from '@/lib/userRole'

export async function GET(request: NextRequest) {
  const user = await getSession()
  if (!USE_DB || user?.isMock) {
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
    if (mockRole !== 'HQ' && mockRole !== 'REGION') return NextResponse.json(null);
    return NextResponse.json(MOCK_HQ_DATA);
  }
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canAccessHQDashboard(user)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  try {
    const region = isRegionRole(user.role) ? (user.effectiveRegion || undefined) : undefined
    const data = await buildHQDashboardData(region)
    return NextResponse.json(data)
  } catch (error) {
    console.error('HQ dashboard data failed to load:', error)
    return NextResponse.json({ error: publicErrorMessage('HQ dashboard data failed to load', error) }, { status: 500 })
  }
}
