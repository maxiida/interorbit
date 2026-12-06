export type AiSource = 'rules' | 'ai' | 'fallback' | 'session' | 'none'

export interface AiClassifyRequest {
  city: string
  orgName: string
  department: string
  contactTitle: string
  contactName?: string
  contactInfo?: string
  maintainerOrg?: string
  remark?: string
}

export interface AiClassifyResult {
  stakeholderType: string
  targetCategoryList: string
  adminLevel: string
  titleLevel: string
  region: string
}

export interface AiClassifyResponse {
  success: true
  data: AiClassifyResult
  meta: {
    needAI: boolean
    usedModel: string | null
    warnings: string[]
    sources: Record<keyof AiClassifyResult, AiSource>
    requiresManualReview?: boolean
    classificationStatus?: 'SUCCESS' | 'AI_INFO_ANOMALY' | 'TECH_FAILED'
    classificationWarning?: string
    manualReviewReason?: string
    techFailedReason?: string
  }
}

export interface RegionDashboardAiInput {
  regionName: string
  periodLabel: string
  dataQuality?: {
    totalRecords: number
    completeRecords: number
    completeRate: number
    minRequiredRecords: number
    minCompleteRate: number
    missing: {
      city: number
      relationType?: number
      targetCategory: number
      adminLevel?: number
      contactTitle: number
      maintainerOrg: number
      latestInteractionDate: number
      lastConfirmedAt: number
    }
  }
  core: {
    totalRelations: number
    targetCoverage: number
    visitCoverage: number
    updateCoverage: number
    targetVisitCoverage: number
    targetUpdateCoverage: number
  }
  delta: {
    totalRelations: number
    targetCoverage: number
    visitCoverage: number
    updateCoverage: number
    targetVisitCoverage: number
    targetUpdateCoverage: number
  }
  titleDistribution: {
    high: number
    mid: number
    low: number
  }
  adminDistribution: {
    provincePlus: number
    city: number
    district: number
    town: number
  }
  relationTypeDistribution: {
    government: number
    media: number
    association: number
  }
  targetList: Array<{
    name: string
    count: number
    ratio: number
  }>
  subMAs: Array<{
    name: string
    coverage: number
    visit: number
    update: number
    total: number
  }>
}

export interface AiInsightItem {
  text: string
  source: Extract<AiSource, 'rules' | 'ai' | 'fallback'>
  key: string
  dimension: string
  priority: number
}

export interface AiInsightSummary {
  healthScore: number | null
  riskLabel: string
  riskEmoji: string
  overallStatus: string
  stabilityLabel: string
  completenessLabel: string
  executionLabel: string
  stabilityNote: string
  completenessNote: string
  executionNote: string
  totalRelations: number
  targetCoverage: number
  visitCoverage: number
  updateCoverage: number
  targetVisitCoverage: number
  targetUpdateCoverage: number
}

export interface AiInsightResponse {
  success: true
  data: {
    summary: AiInsightSummary
    critical: AiInsightItem[]
    potential: AiInsightItem[]
    strengths: AiInsightItem[]
    actions: AiInsightItem[]
  }
  meta: {
    usedModel: string | null
    warnings: string[]
    fallback: boolean
    generatedAt: string
  }
}

// ── AI decision assist ─────────────────────────────────────────────────────────────

export type DecisionRiskLevel = 'high' | 'medium' | 'low'
export type DecisionScenarioType =
  | 'Media Risk'
  | 'Government Inspection'
  | 'Project Promotion'
  | 'Media Interview'
  | 'Complaint Escalation'
  | 'Consumer Watchdog Risk'
  | 'Policy Briefing'
  | 'Industry Event'
  | 'Other'

export interface AiDecisionAssistRequest {
  scenario: string
  region?: string
  city?: string
  cities?: string[]
  riskLevel?: DecisionRiskLevel
  candidateRelations?: AiDecisionCandidateRelation[]
  emptyRecommendationReason?: string
  userRole?: string
  availableRelationTypes?: string[]
  availableTargetCategories?: string[]
}

export interface AiDecisionCandidateRelation {
  id: number
  unitName: string
  department: string
  contactTitle: string
  stakeholderType: string
  targetCategory: string
  titleLevel: string
  regionLevel: string
  lastInteractionDate: string | null
  region: string
  city: string
}

export interface AiDecisionRecommendedRelation {
  id?: number
  /** Filled in by the server from the record after the AI answers; never sent to the model. */
  contactName?: string
  unitName: string
  department: string
  contactTitle: string
  stakeholderType: string
  targetCategory: string
  titleLevel: string
  regionLevel: string
  lastInteractionSummary: string
  matchScore: number
  matchReasons: string[]
  suggestedUse: string
  /** Relationship model fields; older answers have none and the page derives Type and Level instead. */
  relType?: string
  contactLevel?: string
  stance?: 'ally' | 'neutral' | 'critic' | 'unknown'
  /** The colleague with the strongest tie to this person */
  via?: { name: string; office: string; strength: number }
}

export interface AiDecisionScenarioAnalysis {
  scenarioType: DecisionScenarioType
  riskLevel: DecisionRiskLevel
  region: string
  neededRelationTypes: string[]
  neededTargetCategories: string[]
  responseDirections: string[]
  focusAreas?: string[]
}

export interface AiDecisionStrategy {
  government: string[]
  media: string[]
  expert: string[]
  internal: string[]
}

export type AiDecisionStepTiming = 'now' | 'today' | 'week'

/** One playbook step: when to do it and which recommended relationships (by index) it involves. */
export interface AiDecisionStep {
  timing: AiDecisionStepTiming
  action: string
  relationIndexes: number[]
}

export interface AiDecisionResult {
  scenarioAnalysis: AiDecisionScenarioAnalysis
  recommendedRelations: AiDecisionRecommendedRelation[]
  emptyRecommendationReason?: string
  strategy: AiDecisionStrategy
  actions: string[]
  /** Newer responses only; older ones fall back to `actions`. */
  steps?: AiDecisionStep[]
  risks: string[]
  /** Parallel to `risks`: marks the ones that are about a critic or a gap */
  riskStances?: ('critic' | 'unknown')[]
}

export interface AiDecisionAssistResponse {
  success: true
  data: AiDecisionResult
  meta: {
    usedModel: string | null
    warnings: string[]
    isMock: boolean
    generatedAt: string
  }
}
