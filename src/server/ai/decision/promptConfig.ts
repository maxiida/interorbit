import type { AiDecisionAssistRequest, AiDecisionCandidateRelation } from '@/lib/ai/types'
import { nowLocal, parseLocalDate } from '@/lib/appTime'

export const DECISION_RELATION_TYPE_OPTIONS = [
  'Government Agencies',
  'Media & KOLs',
  'Associations & Experts',
  'Other',
] as const

export const DECISION_RISK_LEVELS = ['high', 'medium', 'low'] as const

export const DECISION_SCENARIO_TYPES = [
  'Media Risk',
  'Government Inspection',
  'Project Promotion',
  'Media Interview',
  'Complaint Escalation',
  'Consumer Watchdog Risk',
  'Policy Briefing',
  'Industry Event',
  'Other',
] as const

const PROMPT_ROLE = `You are Orbit, the assistant for Interorbit, a relationship management system. Here you help decide how to handle a public relations scenario. Your job:
1. Understand the scenario and identify its type and risk level
2. Pick the best-matching relationships from the candidates the system provides, and explain why
3. Propose a strategy that combines those relationships
4. Give actionable next steps and risks

Hard rules:
- Never invent relationships outside candidateRelations
- Recommend only relationships from the candidateRelations list
- Never output contact names or phone numbers
- Output strict JSON only, with no explanation and no markdown`

const OUTPUT_SCHEMA = `{
  "scenarioAnalysis": {
    "scenarioType": "scenario type, from the scenario type list only",
    "riskLevel": "high | medium | low",
    "region": "area involved",
    "neededRelationTypes": ["stakeholder types needed, from the list"],
    "neededTargetCategories": ["target segments needed"],
    "responseDirections": ["response directions, 2-4 short items"]
  },
  "recommendedRelations": [
    {
      "id": 0,
      "unitName": "organization (from candidateRelations)",
      "department": "department",
      "contactTitle": "title",
      "stakeholderType": "stakeholder type",
      "targetCategory": "target segment",
      "titleLevel": "seniority",
      "regionLevel": "government level",
      "lastInteractionSummary": "last activity summary, at most 6 words",
      "matchScore": 0,
      "matchReasons": ["reason 1", "reason 2"],
      "suggestedUse": "suggested use, at most 12 words"
    }
  ],
  "emptyRecommendationReason": "why recommendedRelations is empty; omit when it is not",
  "strategy": {
    "government": ["government outreach points, 2-3 items"],
    "media": ["media management points, 2-3 items"],
    "expert": ["expert endorsement points, 2-3 items"],
    "internal": ["internal coordination points, 2-3 items"]
  },
  "actions": ["actionable next steps, 3-5 items, no filler"],
  "steps": [
    {
      "timing": "now | today | week",
      "action": "one step, at most 14 words, naming who to contact",
      "relationIndexes": [0]
    }
  ],
  "risks": ["risks, at most 2 items"]
}`

/**
 * Match score weights:
 * - Location match: 20%
 * - Stakeholder type match: 20%
 * - Key stakeholder category match: 20%
 * - Seniority: 15%
 * - Recent interaction activity: 15%
 * - Past feedback quality: 10%
 */
export function computeMatchScore(
  candidate: AiDecisionCandidateRelation,
  neededRelationTypes: string[],
  neededTargetCategories: string[],
  targetCity: string,
  targetRegion: string,
): number {
  let score = 0

  // Location match 20%
  if (candidate.city === targetCity) score += 20
  else if (candidate.region === targetRegion) score += 10

  // Stakeholder type match 20%
  if (neededRelationTypes.includes(candidate.stakeholderType)) score += 20

  // Category match 20%
  if (neededTargetCategories.some((cat) => candidate.targetCategory.includes(cat))) score += 20

  // Seniority 15%
  if (candidate.titleLevel === 'Senior') score += 15
  else if (candidate.titleLevel === 'Mid-level') score += 10
  else score += 5

  // Recent activity 15% (simplified: any logged interaction scores)
  if (candidate.lastInteractionDate) {
    const lastInteractionDate = parseLocalDate(candidate.lastInteractionDate)
    const days = lastInteractionDate ? (nowLocal().getTime() - lastInteractionDate.getTime()) / 86400000 : Infinity
    if (days <= 90) score += 15
    else if (days <= 180) score += 10
    else score += 5
  }

  // Feedback quality 10% (reserved; base score for now)
  score += 5

  return Math.min(100, score)
}

interface BuildDecisionPromptParams {
  request: AiDecisionAssistRequest
}

export function buildDecisionAssistPrompt({ request }: BuildDecisionPromptParams): string {
  const scenarioTypeList = JSON.stringify(DECISION_SCENARIO_TYPES)
  const riskLevelList = JSON.stringify(DECISION_RISK_LEVELS)
  const relationTypeList = JSON.stringify(
    request.availableRelationTypes ?? DECISION_RELATION_TYPE_OPTIONS,
  )
  const targetCategoryList = request.availableTargetCategories?.length
    ? JSON.stringify(request.availableTargetCategories)
    : '(use the default target segment list)'

  const candidateSection = request.candidateRelations?.length
    ? `Candidate relationships (${request.candidateRelations.length}; recommend only from these):
${JSON.stringify(request.candidateRelations, null, 2)}`
    : `Candidate relationships: none (output an empty recommendation list)
Reason for no recommendations: ${request.emptyRecommendationReason || 'No relationships available in this area or access scope'}`

  return `${PROMPT_ROLE}

Allowed values:
- scenarioType: one of ${scenarioTypeList}
- riskLevel: one of ${riskLevelList}
- neededRelationTypes: from ${relationTypeList}
- neededTargetCategories: from ${targetCategoryList}

Scenario:
Description: ${request.scenario}
Region: ${request.region || 'not specified'}
City: ${request.cities?.length ? request.cities.join(', ') : request.city || 'not specified'}
Risk level hint: ${request.riskLevel ?? 'to be determined'}
User role: ${request.userRole || 'unknown'}

${candidateSection}

Recommendations:
- At most 5
- id must be the id of the relationship in candidateRelations
- matchScore is your overall fit score (integer 0-100)
- matchReasons explain why the relationship fits this scenario (each at most 12 words)
- suggestedUse states the specific use (at most 12 words)
- Recommend only relationships that exist in candidateRelations
- If candidateRelations is empty, output an empty recommendedRelations array and put the reason in emptyRecommendationReason

Next steps:
- 3-5 specific, actionable items with no filler
- Ordered by priority
- Based on the scenario type and the relationships available

Playbook steps (steps):
- 4-6 steps, in the order they should happen
- timing: "now" for the single first move, "today" for the next 24 hours, "week" for the rest of the week
- Each action is one short sentence (at most 14 words) that says who to contact and why
- relationIndexes are 0-based positions in your recommendedRelations array; use [] for internal steps

Risks:
- At most 2
- Point out real gaps, such as too few relationships or missing senior contacts

Output strict JSON only, with no explanation and no markdown:
${OUTPUT_SCHEMA}`
}
