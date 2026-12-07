import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { aiRateLimitedResponse, takeAiRequest } from '@/lib/aiRateLimit'
import { runDecisionAssist } from '@/server/ai/decision/runDecision'
import type { AiDecisionAssistRequest, AiDecisionAssistResponse } from '@/lib/ai/types'
import { nowLocal } from '@/lib/appTime'

export const dynamic = 'force-dynamic'

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 })
}

function isValidRequest(value: unknown): value is AiDecisionAssistRequest {
  if (!value || typeof value !== 'object') return false
  const req = value as AiDecisionAssistRequest
  return typeof req.scenario === 'string' && req.scenario.trim().length >= 5
}

export async function POST(request: NextRequest) {
  const user = await getSession()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  const quota = takeAiRequest(user)
  if (!quota.allowed) return aiRateLimitedResponse(quota.retryAfterSec)

  // Every role gets decision support. What it can recommend is limited to the relationships the user can see:
  // runDecisionAssist applies buildPermissionFilter (HQ: all, Region: its region, Office: its own office's relationships).

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return badRequest('Request body is not valid JSON')
  }

  if (!isValidRequest(body)) {
    return badRequest('Request body is missing the scenario field (at least 5 characters)')
  }

  const result = await runDecisionAssist(user, body)

  if (!result.ok || !result.data) {
    return NextResponse.json(
      { success: false, error: result.error || 'AI recommendation failed' },
      { status: 502 },
    )
  }

  const response: AiDecisionAssistResponse = {
    success: true,
    data: result.data,
    meta: {
      usedModel: result.model || null,
      warnings: [],
      isMock: false,
      generatedAt: nowLocal().toISOString(),
    },
  }

  return NextResponse.json(response)
}
