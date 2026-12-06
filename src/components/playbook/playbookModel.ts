import type {
  AiDecisionRecommendedRelation,
  AiDecisionResult,
  AiDecisionStep,
  AiDecisionStepTiming,
  DecisionRiskLevel,
} from '@/lib/ai/types'
import { TYPE_GROUPS, legacyLevel, legacyType, typeGroupOf, type ContactLevel, type TypeGroup } from '@/lib/relationshipModel'

export type RelationGroup = TypeGroup

type StrategyKey = keyof AiDecisionResult['strategy']

const STRATEGY_BY_GROUP: Partial<Record<TypeGroup, StrategyKey>> = { gov: 'government', media: 'media', biz: 'expert', soc: 'expert' }

/** The five Type groups, each with the strategy lines it reads from the answer. */
export const GROUPS = Object.fromEntries(
  (Object.keys(TYPE_GROUPS) as TypeGroup[]).map((g) => [g, { ...TYPE_GROUPS[g], strategyKey: STRATEGY_BY_GROUP[g] }]),
) as Record<TypeGroup, { label: string; color: string; strategyKey?: StrategyKey }>

export const GROUP_ORDER = Object.keys(TYPE_GROUPS) as TypeGroup[]

/** Type, Level and stance of a recommendation, derived from the older fields when the answer has none. */
export function relationFacts(rel: AiDecisionRecommendedRelation) {
  const legacy = { stakeholderType: rel.stakeholderType, titleLevel: rel.titleLevel, contactTitle: rel.contactTitle, orgName: rel.unitName, targetCategoryList: rel.targetCategory }
  return {
    relType: rel.relType || legacyType(legacy),
    contactLevel: (rel.contactLevel as ContactLevel) || legacyLevel(legacy),
    stance: rel.stance || ('unknown' as const),
  }
}

export function relationGroup(rel: AiDecisionRecommendedRelation): RelationGroup {
  return typeGroupOf(relationFacts(rel).relType)
}

export const URGENCY: Record<DecisionRiskLevel, { label: string; color: string; soft: string; border: string }> = {
  high: { label: 'Urgent', color: '#FF8A8A', soft: 'rgba(255, 107, 107, 0.12)', border: 'rgba(255, 107, 107, 0.38)' },
  medium: { label: 'Moderate', color: '#F5C266', soft: 'rgba(245, 180, 74, 0.12)', border: 'rgba(245, 180, 74, 0.36)' },
  low: { label: 'Routine', color: '#5EE0B4', soft: 'rgba(52, 211, 153, 0.11)', border: 'rgba(52, 211, 153, 0.34)' },
}

export const RISK_LABEL: Record<DecisionRiskLevel, string> = {
  high: 'High risk',
  medium: 'Medium risk',
  low: 'Low risk',
}

export const TIMING_LABEL: Record<AiDecisionStepTiming, string> = {
  now: 'Right now',
  today: 'Within 24 hours',
  week: 'This week',
}

export const SCORE_HELP = 'Match score (0–100): how well this contact fits this situation, based on location, relationship type, seniority and how recently your team was in touch.'

export function scoreTier(score: number) {
  if (score >= 85) return 'Strong fit'
  if (score >= 70) return 'Good fit'
  return 'Possible fit'
}

/** Who to show: the contact's name when the record has one, otherwise their title. */
export function displayName(rel: AiDecisionRecommendedRelation) {
  return rel.contactName?.trim() || rel.contactTitle || rel.unitName
}

export function initials(rel: AiDecisionRecommendedRelation) {
  const source = rel.contactName?.trim() || rel.unitName
  const parts = source.split(/\s+/).filter((p) => /^[A-Za-z]/.test(p))
  if (!parts.length) return source.slice(0, 1).toUpperCase()
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

/** Short organization label for tight spaces: drops county/state prefixes and "Department of". */
export function shortOrg(unitName: string) {
  return unitName
    .replace(/^(?:[A-Z][a-z]+ ){0,2}(?:County|City|State) (?:of )?/, '')
    .replace(/^(?:Department|Office|Bureau) of /, '')
    .replace(/^Texas /, '')
    .trim() || unitName
}

/**
 * Steps from the response, or, for answers made before steps existed, built from `actions`:
 * the first is "now", the next two "today", the rest "this week", each linked to the
 * relationships whose organization or contact it mentions.
 */
export function resolveSteps(result: AiDecisionResult): AiDecisionStep[] {
  if (result.steps?.length) return result.steps
  const rels = result.recommendedRelations
  return result.actions.map((action, i) => {
    const text = action.toLowerCase()
    const relationIndexes = rels
      .map((rel, idx) => {
        const keys = [rel.contactName, shortOrg(rel.unitName), rel.unitName]
          .filter((k): k is string => Boolean(k && k.length > 3))
          .map((k) => k.toLowerCase())
        return keys.some((k) => text.includes(k)) ? idx : -1
      })
      .filter((idx) => idx >= 0)
    const timing: AiDecisionStepTiming = i === 0 ? 'now' : i <= 2 ? 'today' : 'week'
    return { timing, action, relationIndexes }
  })
}

export function buildBrief(scenario: string, result: AiDecisionResult, steps: AiDecisionStep[]) {
  const sa = result.scenarioAnalysis
  const rels = result.recommendedRelations
  const lines = [
    `${sa.scenarioType}${sa.region ? ` · ${sa.region}` : ''} · ${RISK_LABEL[sa.riskLevel] ?? ''}`,
    '',
    `Situation: ${scenario}`,
    '',
    'Action plan',
  ]
  ;(['now', 'today', 'week'] as const).forEach((timing) => {
    const group = steps.filter((s) => s.timing === timing)
    if (!group.length) return
    lines.push(`${TIMING_LABEL[timing]}:`)
    group.forEach((s) => lines.push(`  - ${s.action}`))
  })
  if (rels.length) {
    lines.push('', 'Contacts')
    rels.forEach((r) => {
      const who = [r.contactName, r.contactTitle].filter(Boolean).join(', ')
      lines.push(`  - ${who} · ${r.unitName} (match ${r.matchScore}/100): ${r.suggestedUse}`)
    })
  }
  if (result.risks.length) {
    lines.push('', 'Watch out')
    result.risks.forEach((r) => lines.push(`  - ${r}`))
  }
  return lines.join('\n')
}
