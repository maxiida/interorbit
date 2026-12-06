import { buildPermissionFilter } from '@/lib/auth'
import type { SessionUser } from '@/lib/auth'
import { requestAiJson } from '@/server/ai/shared/apiClient'
import { buildDecisionAssistPrompt } from '@/server/ai/decision/promptConfig'
import type {
  AiDecisionAssistRequest,
  AiDecisionResult,
  AiDecisionCandidateRelation,
} from '@/lib/ai/types'
import prisma from '@/lib/prisma'
import { USE_DB } from '@/lib/db'
import { getRegionNameVariants, normalizeRegionName } from '@/lib/constants'

// Roughly infer a stakeholder type from the scenario text (a soft filter to recall likely matches first)
const STAKEHOLDER_TYPE_KEYWORDS: [RegExp, string][] = [
  [/\b(?:media|press|reporter|journalist|news|interview|coverage|influencer|creator)\b/i, 'Media'],
  [/\b(?:government|regulator|agency|inspection|official|city|county|state|policy)\b/i, 'Government'],
  [/\b(?:association|chamber|expert|professor|university|industry group)\b/i, 'Associations'],
]

export interface RunDecisionOptions {
  // Mobile: every user can search company-wide relationships (mobile shows no sensitive details),
  // so skip buildPermissionFilter and the non-HQ region visibility limit
  allAccess?: boolean
}

interface CandidateRelationFetchResult {
  relations: AiDecisionCandidateRelation[]
  contactNames?: Map<number, string>
  emptyReason?: string
  normalizedRegion?: string
  normalizedCities: string[]
}

function parseCityList(body: AiDecisionAssistRequest): string[] {
  const rawValues = [
    ...(Array.isArray(body.cities) ? body.cities : []),
    body.city || '',
  ]

  const seen = new Set<string>()
  for (const raw of rawValues) {
    String(raw)
      .split(/[,\s，、;；]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .forEach((item) => seen.add(item))
  }
  return Array.from(seen)
}

function formatRegionScope(region?: string, cities: string[] = []) {
  const parts = []
  if (region) parts.push(region)
  if (cities.length) parts.push(cities.join(', '))
  return parts.length ? parts.join(' / ') : 'your access scope'
}

export function hydrateRecommendedRelationIds(
  data: AiDecisionResult,
  candidates: AiDecisionCandidateRelation[],
) {
  if (!Array.isArray(data.recommendedRelations) || !candidates.length) return

  data.recommendedRelations = data.recommendedRelations.map((relation) => {
    if (
      typeof relation.id === 'number'
      && candidates.some((candidate) => candidate.id === relation.id)
    ) {
      return relation
    }

    const matched = candidates.find((candidate) => (
      candidate.unitName === relation.unitName
      && candidate.department === relation.department
      && candidate.contactTitle === relation.contactTitle
    )) || candidates.find((candidate) => (
      candidate.unitName === relation.unitName
      && candidate.department === relation.department
    ))

    return matched ? { ...relation, id: matched.id } : relation
  })
}

async function fetchCandidateRelations(
  user: SessionUser,
  body: AiDecisionAssistRequest,
  opts: RunDecisionOptions,
): Promise<CandidateRelationFetchResult> {
  const requestedRegion = normalizeRegionName(body.region)
  const userRegion = normalizeRegionName(user.effectiveRegion || user.region)
  const normalizedCities = parseCityList(body)
  const allAccess = !!opts.allAccess

  // Demo/mock sessions (including a forged demo cookie) must not read the real database, same as other data routes
  if (!USE_DB || user.isMock) {
    return {
      relations: [],
      normalizedRegion: requestedRegion || (allAccess || user.role === 'HQ' ? undefined : userRegion),
      normalizedCities,
      emptyReason: 'Offline or demo data mode: cannot read recommendations from the relationship database.',
    }
  }

  if (!allAccess && user.role !== 'HQ' && requestedRegion && requestedRegion !== userRegion) {
    return {
      relations: [],
      normalizedRegion: requestedRegion,
      normalizedCities,
      emptyReason: `The region you entered (${requestedRegion}) is outside your access; this account can only view ${userRegion || 'its own region'}.`,
    }
  }

  // Company-wide mode: no permission filter; scope comes entirely from the region/city entered (same as the HQ view)
  const permFilter = allAccess ? {} : await buildPermissionFilter(user)
  const scopedRegion = allAccess || user.role === 'HQ'
    ? requestedRegion
    : (requestedRegion || userRegion)
  const cityFilter = normalizedCities.length === 1
    ? { city: normalizedCities[0] }
    : normalizedCities.length > 1
      ? { city: { in: normalizedCities } }
      : {}
  const regionFilter = scopedRegion
    ? { region: { in: getRegionNameVariants(scopedRegion) } }
    : {}

  const baseWhere = {
    isDeleted: false,
    relationStatus: 'NORMAL',
    ...permFilter,
    ...regionFilter,
    ...cityFilter,
  }

  // Infer a stakeholderType keyword from the scenario (soft filter)
  let stakeholderKeyword: string | null = null
  for (const [kw, type] of STAKEHOLDER_TYPE_KEYWORDS) {
    if (kw.test(body.scenario)) { stakeholderKeyword = type; break }
  }

  const select = {
    id: true,
    orgName: true,
    department: true,
    contactTitle: true,
    stakeholderType: true,
    titleLevel: true,
    adminLevel: true,
    latestInteractionDate: true,
    region: true,
    city: true,
    contactName: true,
    targetCategory: { select: { name: true } },
  } as const

  const orderBy = [{ interactionDateDt: 'desc' as const }, { updatedAt: 'desc' as const }]

  let records = stakeholderKeyword
    ? await prisma.prmRecord.findMany({
        where: { ...baseWhere, stakeholderType: { contains: stakeholderKeyword } },
        take: 50,
        orderBy,
        select,
      })
    : []

  // Too few matches: fall back to all records (no stakeholderType filter)
  if (records.length < 10) {
    records = await prisma.prmRecord.findMany({
      where: baseWhere,
      take: 50,
      orderBy,
      select,
    })
  }

  // Names stay out of the prompt; they are attached to the answer afterwards
  const contactNames = new Map(records.map((r) => [r.id, r.contactName || '']))
  const relations = records.map((r) => ({
    id: r.id,
    unitName: r.orgName,
    department: r.department,
    contactTitle: r.contactTitle,
    stakeholderType: r.stakeholderType,
    targetCategory: r.targetCategory?.name ?? '',
    titleLevel: r.titleLevel,
    regionLevel: r.adminLevel,
    lastInteractionDate: r.latestInteractionDate || null,
    region: r.region,
    city: r.city,
  }))

  return {
    relations,
    contactNames,
    normalizedRegion: scopedRegion || undefined,
    normalizedCities,
    emptyReason: relations.length === 0
      ? `No relationships to recommend in ${formatRegionScope(scopedRegion, normalizedCities)}. Check the location, or add relationships for this area first.`
      : undefined,
  }
}

export interface RunDecisionResult {
  ok: boolean
  data?: AiDecisionResult
  model?: string | null
  error?: string
}

// Decision core: fetch candidates → build prompt → call AI → backfill ids / empty-result reason.
// Shared by desktop and mobile; the only difference is opts.allAccess (whether to apply the permission filter).
export async function runDecisionAssist(
  user: SessionUser,
  body: AiDecisionAssistRequest,
  opts: RunDecisionOptions = {},
): Promise<RunDecisionResult> {
  const candidateResult = await fetchCandidateRelations(user, body, opts)

  const aiRequest: AiDecisionAssistRequest = {
    ...body,
    region: candidateResult.normalizedRegion || body.region,
    cities: candidateResult.normalizedCities,
    city: candidateResult.normalizedCities.join('、') || body.city,
    userRole: user.role,
    candidateRelations: candidateResult.relations,
    emptyRecommendationReason: candidateResult.emptyReason,
  }

  const prompt = buildDecisionAssistPrompt({ request: aiRequest })

  const aiResponse = await requestAiJson<AiDecisionResult>({
    prompt,
    scope: 'decision',
    timeoutMs: 60_000,
  })

  if (!aiResponse.ok) {
    return { ok: false, error: aiResponse.error._error || 'AI decision generation failed' }
  }

  const data = aiResponse.data
  if (!Array.isArray(data.recommendedRelations)) {
    data.recommendedRelations = []
  }
  hydrateRecommendedRelationIds(data, candidateResult.relations)
  const names = candidateResult.contactNames
  if (names) {
    data.recommendedRelations = data.recommendedRelations.map((relation) => (
      typeof relation.id === 'number' && names.get(relation.id)
        ? { ...relation, contactName: names.get(relation.id) }
        : relation
    ))
  }
  if (Array.isArray(data.steps)) {
    const count = data.recommendedRelations.length
    data.steps = data.steps
      .filter((step) => step && typeof step.action === 'string' && step.action.trim())
      .map((step) => ({
        timing: step.timing === 'now' || step.timing === 'today' ? step.timing : 'week',
        action: step.action.trim(),
        relationIndexes: Array.isArray(step.relationIndexes)
          ? step.relationIndexes.filter((i) => Number.isInteger(i) && i >= 0 && i < count)
          : [],
      }))
  }
  if (!data.recommendedRelations.length) {
    data.emptyRecommendationReason = data.emptyRecommendationReason
      || candidateResult.emptyReason
      || 'None of the candidate relationships fit this scenario. Widen the region or city and try again.'
  }

  return { ok: true, data, model: aiResponse.model || null }
}
