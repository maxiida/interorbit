import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { aiRateLimitedResponse, takeAiRequest } from '@/lib/aiRateLimit'
import type { RegionDashboardAiInput } from '@/lib/ai/types'
import { isRegionRole } from '@/lib/userRole'
import { analyzeRegionInsight } from '@/server/ai/insight/service'

export const dynamic = 'force-dynamic'

function badRequest(message: string, details?: unknown) {
  return NextResponse.json({ error: message, details }, { status: 400 })
}

function isValidInsightInput(value: unknown): value is RegionDashboardAiInput {
  if (!value || typeof value !== 'object') return false
  const input = value as RegionDashboardAiInput
  return Boolean(
    typeof input.regionName === 'string'
    && typeof input.periodLabel === 'string'
    && input.core
    && input.delta
    && input.titleDistribution
    && input.adminDistribution
    && input.relationTypeDistribution
    && Array.isArray(input.targetList)
    && Array.isArray(input.subMAs),
  )
}

export async function POST(request: NextRequest) {
  const user = await getSession()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  if (!isRegionRole(user.role) && user.role !== 'HQ') {
    return NextResponse.json({ error: 'You do not have access to AI region analysis' }, { status: 403 })
  }
  const quota = takeAiRequest(user)
  if (!quota.allowed) return aiRateLimitedResponse(quota.retryAfterSec)

  let body: unknown
  try {
    body = await request.json()
  } catch (error) {
    return badRequest('Request body is not valid JSON', error instanceof Error ? error.message : String(error))
  }

  const inputCandidate = body && typeof body === 'object' && 'input' in (body as Record<string, unknown>)
    ? (body as { input: unknown }).input
    : body

  if (!isValidInsightInput(inputCandidate)) {
    return badRequest('Request body is missing valid region AI input data')
  }

  const result = await analyzeRegionInsight(inputCandidate)
  return NextResponse.json(result)
}
