import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { aiRateLimitedResponse, takeAiRequest } from '@/lib/aiRateLimit'
import prisma from '@/lib/prisma'
import { USE_DB, demoSessionForbidden } from '@/lib/db'
import type { AiClassifyRequest } from '@/lib/ai/types'
import { classification } from '@/server/ai'
import { DEFAULT_TARGET_OPTIONS } from '@/server/ai/classification/service'

function badRequest(message: string, details?: unknown) {
  return NextResponse.json({ error: message, details }, { status: 400 })
}

function normalizeRequestBody(body: Record<string, unknown>): AiClassifyRequest {
  return {
    city: String(body.city || '').trim(),
    orgName: String(body.orgName || '').trim(),
    department: String(body.department || '').trim(),
    contactTitle: String(body.contactTitle || '').trim(),
    contactName: String(body.contactName || '').trim(),
    contactInfo: String(body.contactInfo || '').trim(),
    maintainerOrg: String(body.maintainerOrg || '').trim(),
    remark: String(body.remark || '').trim(),
  }
}

export async function POST(request: NextRequest) {
  // Note: this endpoint has no USE_DB guard; even when the DB is unavailable, classification still runs with the default target list
  const user = await getSession()
  if (USE_DB && user?.isMock) return demoSessionForbidden()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  const quota = takeAiRequest(user)
  if (!quota.allowed) return aiRateLimitedResponse(quota.retryAfterSec)

  let body: Record<string, unknown> | null = null
  try {
    body = await request.json()
  } catch (error) {
    return badRequest('Request body is not valid JSON', error instanceof Error ? error.message : String(error))
  }

  if (!body || typeof body !== 'object') {
    return badRequest('Request body must be an object')
  }

  const input = normalizeRequestBody(body)

  // Minimal validation: classification is impossible without city and orgName, so say why
  if (!input.city || !input.orgName) {
    console.error('[classify] missing required fields city=%s orgName=%s', input.city, input.orgName)
    return badRequest('city(city) and orgName (organization name) are required; cannot classify')
  }

  // department / contactTitle missing only logs a warning; classification is still attempted
  if (!input.department || !input.contactTitle) {
    console.warn('[classify] missing optional fields department=%s contactTitle=%s; trying rule-based classification', input.department, input.contactTitle)
  }

  // Load the target list config; fall back to built-in defaults when the DB is unavailable
  let targetOptions: string[]
  if (USE_DB) {
    try {
      const targets = await prisma.targetCategory.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
        select: { name: true },
      })
      targetOptions = targets.length ? targets.map((item) => item.name) : [...DEFAULT_TARGET_OPTIONS]
    } catch (dbErr) {
      console.warn('[classify] Could not read targetCategory from the DB; falling back to the default list', dbErr)
      targetOptions = [...DEFAULT_TARGET_OPTIONS]
    }
  } else {
    targetOptions = [...DEFAULT_TARGET_OPTIONS]
  }

  try {
    const result = await classification.analyzeRecordClassification(input, {
      role: user.role,
      userRegion: user.region || '',
      targetOptions,
    })
    return NextResponse.json(result)
  } catch (err) {
    console.error('[classify] analyzeRecordClassification threw an error', err)
    return NextResponse.json(
      { error: `AI classification service error: ${err instanceof Error ? err.message : String(err)}` },
      { status: 500 },
    )
  }
}
