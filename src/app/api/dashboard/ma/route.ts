import { NextRequest, NextResponse } from 'next/server'
import { publicErrorMessage } from '@/lib/apiErrors'
import { getSession } from '@/lib/auth'
import { buildMADashboardData } from '@/lib/dashboard/maDashboard'
import { USE_DB } from '@/lib/db'
import { MOCK_MA_DATA } from '@/lib/mock/dashboardData'
import { MOCK_ROLE_COOKIE, parseMockRole } from '@/lib/mockRole'

export async function GET(request: NextRequest) {
  const user = await getSession()
  if (!USE_DB || user?.isMock) {
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value);
    if (mockRole !== 'LOCAL') return NextResponse.json(null);
    return NextResponse.json(MOCK_MA_DATA);
  }
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const data = await buildMADashboardData(user)
    return NextResponse.json(data)
  } catch (error) {
    console.error('MA workspace data failed to load:', error)
    return NextResponse.json({ error: publicErrorMessage('MA workspace data failed to load', error) }, { status: 500 })
  }
}
