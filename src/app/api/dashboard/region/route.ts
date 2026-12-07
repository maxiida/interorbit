import { NextRequest, NextResponse } from 'next/server'
import { publicErrorMessage } from '@/lib/apiErrors'
import { getSession } from '@/lib/auth'
import {
  buildRegionDashboardData,
  resolveRegionDashboardName,
} from '@/lib/dashboard/regionDashboard'
import { USE_DB } from '@/lib/db'
import { getMockRegionData } from '@/lib/mock/dashboardData'
import { MOCK_ROLE_COOKIE, MOCK_SIM_REGION, parseMockRole } from '@/lib/mockRole'
import { isRegionRole } from '@/lib/userRole'

export async function GET(request: NextRequest) {
  const user = await getSession()
  if (!USE_DB || user?.isMock) {
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
    if (mockRole === 'LOCAL') return NextResponse.json(null);
    const region = request.nextUrl.searchParams.get('region') || MOCK_SIM_REGION;
    return NextResponse.json(getMockRegionData(region));
  }
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isRegionRole(user.role) && user.role !== 'HQ') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const requestedRegion = request.nextUrl.searchParams.get('region') || ''
    // Region admins only ever see their own region; one without a region sees none.
    if (user.role !== 'HQ' && !user.effectiveRegion) {
      return NextResponse.json({ error: 'Your account has no region' }, { status: 403 })
    }
    const regionName = await resolveRegionDashboardName(
      user.role === 'HQ' ? requestedRegion : user.effectiveRegion,
    )

    const organizationYear = Number(request.nextUrl.searchParams.get('organizationYear'))
    const organizationQuarter = Number(request.nextUrl.searchParams.get('organizationQuarter'))
    const selectedOrganizationQuarter = Number.isInteger(organizationYear)
      && organizationYear >= 2026
      && Number.isInteger(organizationQuarter)
      && organizationQuarter >= 1
      && organizationQuarter <= 4
      ? { year: organizationYear, quarter: organizationQuarter }
      : undefined
    const data = await buildRegionDashboardData(regionName, selectedOrganizationQuarter)
    return NextResponse.json(data)
  } catch (error) {
    console.error('Region dashboard data failed to load:', error)
    return NextResponse.json({ error: publicErrorMessage('Region dashboard data failed to load', error) }, { status: 500 })
  }
}
