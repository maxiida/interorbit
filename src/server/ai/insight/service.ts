import type {
  AiInsightItem,
  AiInsightResponse,
  AiSource,
  RegionDashboardAiInput,
} from '@/lib/ai/types'
import { requestAiJson, type AiClientError } from '@/server/ai/shared/apiClient'
import { nowLocal } from '@/lib/appTime'

interface InsightMetrics {
  healthScore: number
  riskLabel: string
  riskEmoji: string
  overallStatus: string
  stabilityLabel: string
  completenessLabel: string
  executionLabel: string
  totalRelations: number
  totalRelationsDelta: number
  targetCoverage: number
  targetCoverageDelta: number
  totalVisit: number
  totalUpdate: number
  totalUpdateDelta: number
  tgtVisit: number
  tgtUpdate: number
  execGap: number
  highRatio: number
  midRatio: number
  lowRatio: number
  townRatio: number
  govRatio: number
  mediaRatio: number
  assocRatio: number
  emptyTargets: string[]
  criticalEmpty: string[]
  weakTargets: string[]
  maGap: number
  maTail: string[]
  maHead: string[]
  maLaggards: string[]
  maLaggardRatio: number
  maCount: number
  structureZeroCount: number
  declineCount: number
  severeSignalCount: number
  highRiskEligible: boolean
  hardRulesApplied: string[]
  totalRelationsTrendLabel: string
  targetCoverageLevel: string
  totalVisitLevel: string
  totalUpdateLevel: string
  targetUpdateLevel: string
  structureLevel: string
}

interface InsightDraft {
  overallStatus: string
  stabilityNote: string
  completenessNote: string
  executionNote: string
  critical: string[]
  potential: string[]
  strengths: string[]
  actions: string[]
}

interface InsightSlot {
  key: string
  label: string
  type: 'analysis' | 'action'
  dimension: string
  priority: number
  maxLen: number
  claim: string
  evidence: string
  reasoning: string
  keywords: string[][]
  field?: keyof InsightDraft
  index?: number
}

interface InsightSignalPack {
  overview: InsightSlot
  notes: {
    stabilityNote: InsightSlot
    completenessNote: InsightSlot
    executionNote: InsightSlot
  }
  critical: InsightSlot[]
  potential: InsightSlot[]
  strengths: InsightSlot[]
  actions: InsightSlot[]
}

interface InsightDraftResponse {
  draft: InsightDraft
  _rawResponse: string
  _model: string | null
}

interface FinalInsightBundle {
  overallStatus: string
  stabilityNote: string
  completenessNote: string
  executionNote: string
  critical: AiInsightItem[]
  potential: AiInsightItem[]
  strengths: AiInsightItem[]
  actions: AiInsightItem[]
  _model: string | null
  _error: string
  _parseError: boolean
  _warnings: string[]
  _fallback: boolean
}

interface AnalyzeRegionInsightOptions {
  noAI?: boolean
  model?: string
  timeoutMs?: number
}

interface InsightDataQualityAssessment {
  scorable: boolean
  reasons: string[]
}

interface ScoreBand {
  min: number
  ratio: number
  level: string
}

function isInsightDraftResponse(
  value: InsightDraftResponse | AiClientError | null | undefined,
): value is InsightDraftResponse {
  return !!value && !('_error' in value) && !('_parseError' in value)
}

function sum(arr: number[]) {
  return arr.reduce((acc, item) => acc + (Number(item) || 0), 0)
}

function safeDiv(a: number, b: number) {
  return b > 0 ? a / b : 0
}

function trimText(value: string | null | undefined) {
  return typeof value === 'string' ? value.replace(/\s+/g, '').trim() : ''
}

function clampInt(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.round(Number(value) || 0)))
}

function countTrue(values: boolean[]) {
  return values.filter(Boolean).length
}

function pickBand(value: number, bands: ScoreBand[]) {
  return bands.find((band) => value >= band.min) || bands[bands.length - 1]
}

function scoreByBand(value: number, weight: number, bands: ScoreBand[]) {
  const band = pickBand(value, bands)
  return {
    score: Math.round(weight * band.ratio),
    level: band.level,
  }
}

function describeTrend(delta: number) {
  if (delta >= 0.12) return 'Strong growth'
  if (delta >= 0.03) return 'Slight growth'
  if (delta > -0.05) return 'Flat'
  if (delta > -0.12) return 'Slight decline'
  return 'Sharp decline'
}

function toInsightSource(source: string): Extract<AiSource, 'ai' | 'fallback' | 'rules'> {
  if (source === 'AI generated' || source === 'AI rewrite') return 'ai'
  if (source === 'Rule fallback') return 'fallback'
  return 'rules'
}

function assessInsightDataQuality(input: RegionDashboardAiInput): InsightDataQualityAssessment {
  const totalRecords = input.dataQuality?.totalRecords ?? input.core?.totalRelations ?? 0
  const completeRate = input.dataQuality?.completeRate
  const minRequiredRecords = input.dataQuality?.minRequiredRecords ?? 5
  const minCompleteRate = input.dataQuality?.minCompleteRate ?? 0.7
  const reasons: string[] = []

  if (totalRecords <= 0) {
    reasons.push('No relationship data to analyze in the current scope')
  } else if (totalRecords < minRequiredRecords) {
    reasons.push(`Only  ${totalRecords}  relationships on file, below the minimum sample of  ${minRequiredRecords}  required for analysis`)
  }

  if (typeof completeRate === 'number' && totalRecords > 0 && completeRate < minCompleteRate) {
    reasons.push(`Key field completeness is  ${Math.round(completeRate * 100)}%, below the minimum of  ${Math.round(minCompleteRate * 100)}%  required for analysis`)
  }

  if (totalRecords > 0 && !input.targetList.length) {
    reasons.push('Segment list is not configured, so coverage cannot be calculated')
  }

  return {
    scorable: reasons.length === 0,
    reasons,
  }
}

function buildUnscorableInsight(input: RegionDashboardAiInput, reasons: string[]): AiInsightResponse {
  const reasonText = reasons.join('; ') || 'Current data is not enough to support a score'

  return {
    success: true,
    data: {
      summary: {
        healthScore: null,
        riskLabel: 'Not Scorable',
        riskEmoji: '',
        overallStatus: `No data / not scorable: ${reasonText}. Fill in relationship data, then generate the analysis again.`,
        stabilityLabel: 'Not Scorable',
        completenessLabel: 'Not Scorable',
        executionLabel: 'Not Scorable',
        stabilityNote: 'Not enough samples to judge trend stability.',
        completenessNote: 'Key fields or configuration are missing, so resource completeness cannot be judged.',
        executionNote: 'Not enough maintenance records to judge execution quality.',
        totalRelations: input.core?.totalRelations || 0,
        targetCoverage: input.core?.targetCoverage || 0,
        visitCoverage: input.core?.visitCoverage || 0,
        updateCoverage: input.core?.updateCoverage || 0,
        targetVisitCoverage: input.core?.targetVisitCoverage || 0,
        targetUpdateCoverage: input.core?.targetUpdateCoverage || 0,
      },
      critical: [],
      potential: [],
      strengths: [],
      actions: [],
    },
    meta: {
      usedModel: null,
      warnings: [`Not enough data; AI analysis stopped: ${reasonText}`],
      fallback: true,
      generatedAt: nowLocal().toISOString(),
    },
  }
}

export function computeInsightMetrics(input: RegionDashboardAiInput) {
  const core = input.core || {
    totalRelations: 0,
    targetCoverage: 0,
    visitCoverage: 0,
    updateCoverage: 0,
    targetVisitCoverage: 0,
    targetUpdateCoverage: 0,
  }
  const delta = input.delta || {
    totalRelations: 0,
    targetCoverage: 0,
    visitCoverage: 0,
    updateCoverage: 0,
    targetVisitCoverage: 0,
    targetUpdateCoverage: 0,
  }
  const title = input.titleDistribution || { high: 0, mid: 0, low: 0 }
  const admin = input.adminDistribution || { provincePlus: 0, city: 0, district: 0, town: 0 }
  const relation = input.relationTypeDistribution || { government: 0, media: 0, association: 0 }
  const targetList = Array.isArray(input.targetList) ? input.targetList : []
  const subMAs = Array.isArray(input.subMAs) ? input.subMAs : []

  const titleTotal = sum([title.high, title.mid, title.low])
  const adminTotal = sum([admin.provincePlus, admin.city, admin.district, admin.town])
  const relationTotal = sum([relation.government, relation.media, relation.association])

  const highRatio = safeDiv(title.high, titleTotal)
  const midRatio = safeDiv(title.mid, titleTotal)
  const lowRatio = safeDiv(title.low, titleTotal)
  const townRatio = safeDiv(admin.town, adminTotal)
  const govRatio = safeDiv(relation.government, relationTotal)
  const mediaRatio = safeDiv(relation.media, relationTotal)
  const assocRatio = safeDiv(relation.association, relationTotal)

  const emptyTargets = targetList.filter((item) => (item.count || 0) === 0).map((item) => item.name)
  const weakTargets = targetList
    .filter((item) => (item.count || 0) > 0 && (item.count || 0) <= 3)
    .map((item) => item.name)

  const maCoverages = subMAs.map((item) => item.coverage || 0)
  const maGap = maCoverages.length ? Math.max(...maCoverages) - Math.min(...maCoverages) : 0
  const maSorted = [...subMAs].sort((left, right) => (left.coverage || 0) - (right.coverage || 0))
  const maTail = maSorted.slice(0, Math.min(2, maSorted.length)).map((item) => item.name)
  const maHead = maSorted.slice(-Math.min(2, maSorted.length)).map((item) => item.name)
  const MA_BENCHMARK = 0.65
  const maLaggards = subMAs.filter((item) => (item.coverage || 0) < MA_BENCHMARK)
  const maLaggardRatio = subMAs.length ? maLaggards.length / subMAs.length : 0

  const totalUpdate = core.updateCoverage || 0
  const totalVisit = core.visitCoverage || 0
  const tgtUpdate = core.targetUpdateCoverage || 0
  const tgtVisit = core.targetVisitCoverage || 0
  const execGap = tgtUpdate - totalUpdate
  const CRITICAL_EMPTY_KEYS = ['Industry Regulators', 'Universities & Think Tanks', 'Industry Experts', 'Experts']
  const criticalEmpty = emptyTargets.filter((name) =>
    CRITICAL_EMPTY_KEYS.some((keyword) => name.includes(keyword)),
  )
  const structureZeroCount = emptyTargets.length

  const trendBand = scoreByBand(delta.totalRelations || 0, 10, [
    { min: 0.10, ratio: 1, level: 'Strong growth' },
    { min: 0, ratio: 0.8, level: 'Stable' },
    { min: -0.05, ratio: 0.7, level: 'Slight dip' },
    { min: -0.12, ratio: 0.45, level: 'Decline' },
    { min: Number.NEGATIVE_INFINITY, ratio: 0.2, level: 'Sharp decline' },
  ])
  const targetCoverageBand = scoreByBand(core.targetCoverage || 0, 20, [
    { min: 0.85, ratio: 1, level: 'Strong' },
    { min: 0.70, ratio: 0.85, level: 'Fairly strong' },
    { min: 0.55, ratio: 0.65, level: 'Neutral' },
    { min: 0.40, ratio: 0.45, level: 'Weak' },
    { min: Number.NEGATIVE_INFINITY, ratio: 0.25, level: 'Thin' },
  ])
  const totalVisitBand = scoreByBand(totalVisit, 15, [
    { min: 0.80, ratio: 1, level: 'Strong' },
    { min: 0.65, ratio: 0.8, level: 'Fairly strong' },
    { min: 0.50, ratio: 0.6, level: 'Neutral' },
    { min: 0.35, ratio: 0.4, level: 'Weak' },
    { min: Number.NEGATIVE_INFINITY, ratio: 0.2, level: 'Thin' },
  ])
  const totalUpdateBand = scoreByBand(totalUpdate, 25, [
    { min: 0.85, ratio: 1, level: 'Strong' },
    { min: 0.70, ratio: 0.84, level: 'Fairly strong' },
    { min: 0.55, ratio: 0.68, level: 'Neutral' },
    { min: 0.50, ratio: 0.56, level: 'Weak' },
    { min: 0.40, ratio: 0.36, level: 'Thin' },
    { min: Number.NEGATIVE_INFINITY, ratio: 0.2, level: 'Thin' },
  ])
  const targetUpdateBand = scoreByBand(tgtUpdate, 20, [
    { min: 0.90, ratio: 1, level: 'Strong' },
    { min: 0.85, ratio: 0.9, level: 'Fairly strong' },
    { min: 0.70, ratio: 0.75, level: 'Neutral' },
    { min: 0.55, ratio: 0.55, level: 'Weak' },
    { min: 0.40, ratio: 0.35, level: 'Thin' },
    { min: Number.NEGATIVE_INFINITY, ratio: 0.15, level: 'Thin' },
  ])

  let structureScore = 10
  if (structureZeroCount >= 5) structureScore = 4
  else if (structureZeroCount >= 3) structureScore = 6
  else if (structureZeroCount >= 1) structureScore = 8
  if (criticalEmpty.length >= 1) structureScore -= Math.min(2, criticalEmpty.length)
  if (mediaRatio === 0 || assocRatio === 0) structureScore -= 1
  structureScore = Math.max(2, structureScore)

  let structureLevel = 'Complete'
  if (structureZeroCount >= 3 || criticalEmpty.length >= 1) structureLevel = 'Clear gaps'
  else if (structureZeroCount >= 1 || mediaRatio < 0.10 || assocRatio < 0.10) structureLevel = 'Some gaps'
  else if (mediaRatio < 0.18 || assocRatio < 0.18 || townRatio < 0.08) structureLevel = 'Largely Complete'

  const hardRulesApplied: string[] = []
  let healthScore = [
    trendBand.score,
    targetCoverageBand.score,
    totalVisitBand.score,
    totalUpdateBand.score,
    targetUpdateBand.score,
    structureScore,
  ].reduce((acc, item) => acc + item, 0)

  if (totalUpdate < 0.50) {
    healthScore -= totalUpdate < 0.40 ? 8 : 6
    hardRulesApplied.push('Total freshness below 50%: hard deduction applied')
  }

  if (totalUpdate < 0.50 && totalVisit < 0.35) {
    healthScore -= 4
    hardRulesApplied.push('Total freshness and total engagement are both weak: extra execution deduction')
  }

  const declineCount = countTrue([
    (delta.totalRelations || 0) <= -0.10,
    (delta.targetCoverage || 0) <= -0.05,
    (delta.visitCoverage || 0) <= -0.05,
    (delta.updateCoverage || 0) <= -0.05,
    (delta.targetUpdateCoverage || 0) <= -0.05,
  ])
  const severeSignalCount = countTrue([
    (core.targetCoverage || 0) < 0.50,
    totalVisit < 0.35,
    totalUpdate < 0.50,
    tgtUpdate < 0.60,
    structureZeroCount >= 3 || criticalEmpty.length >= 1,
  ])
  const highRiskEligible = declineCount >= 2 && severeSignalCount >= 2 && tgtUpdate < 0.85

  if (core.targetCoverage >= 0.70 && healthScore < 60) {
    healthScore = 60
    hardRulesApplied.push('Target coverage rate at or above 70%: score floor of 60 applied')
  }

  if (tgtUpdate >= 0.85 && healthScore < 60) {
    healthScore = 60
    hardRulesApplied.push('Target freshness at or above 85%: high-risk band not allowed')
  }

  if (!highRiskEligible && healthScore < 60) {
    healthScore = 60
    hardRulesApplied.push('No simultaneous decline across metrics: high-risk band not allowed')
  }

  healthScore = clampInt(healthScore, 0, 100)

  let riskLabel = 'High Risk'
  let riskEmoji = '🔴'
  if (healthScore >= 80) {
    riskLabel = 'Healthy'
    riskEmoji = '🟢'
  } else if (healthScore >= 60) {
    riskLabel = 'Medium Risk'
    riskEmoji = '🟡'
  }

  let overallStatus = 'Overall in the controllable medium-risk range; the base has weak spots, but core metrics are not declining together; there is still a window for targeted fixes.'
  if (riskLabel === 'Healthy') {
    overallStatus = 'Overall in the healthy range; key maintenance, base engagement and structure are roughly balanced; focus can shift to local reinforcement and filling structural gaps.'
  } else if (highRiskEligible && healthScore < 60) {
    overallStatus = 'Overall in the high-risk range; base engagement, coverage and trend are all weakening; progress on key matters will keep being constrained.'
  } else if (tgtUpdate >= 0.70 && totalUpdate < 0.50) {
    overallStatus = 'Overall in the controllable medium-risk range; key maintenance is holding, but base updates and coverage are weak; fix the basics this period so risk does not grow.'
  }

  let stabilityLabel = 'Medium'
  if (declineCount === 0 && totalUpdate >= 0.65 && (delta.totalRelations || 0) >= 0) stabilityLabel = 'High'
  else if (declineCount >= 2 || (delta.updateCoverage || 0) <= -0.08) stabilityLabel = 'Low'

  let completenessLabel = 'Mostly Complete'
  if (structureZeroCount === 0 && (core.targetCoverage || 0) >= 0.70) completenessLabel = 'Complete'
  else if (structureZeroCount >= 2 || criticalEmpty.length >= 1 || (core.targetCoverage || 0) < 0.40) completenessLabel = 'Incomplete'

  let executionLabel = 'Medium'
  if (totalUpdate >= 0.70 && tgtUpdate >= 0.75 && totalVisit >= 0.60) executionLabel = 'High'
  else if (totalUpdate < 0.50 || (totalVisit < 0.35 && tgtUpdate < 0.60)) executionLabel = 'Low'

  const metrics: InsightMetrics = {
    healthScore,
    riskLabel,
    riskEmoji,
    overallStatus,
    stabilityLabel,
    completenessLabel,
    executionLabel,
    totalRelations: core.totalRelations || 0,
    totalRelationsDelta: delta.totalRelations || 0,
    targetCoverage: core.targetCoverage || 0,
    targetCoverageDelta: delta.targetCoverage || 0,
    totalVisit,
    totalUpdate,
    totalUpdateDelta: delta.updateCoverage || 0,
    tgtVisit,
    tgtUpdate,
    execGap,
    highRatio,
    midRatio,
    lowRatio,
    townRatio,
    govRatio,
    mediaRatio,
    assocRatio,
    emptyTargets,
    criticalEmpty,
    weakTargets,
    maGap,
    maTail,
    maHead,
    maLaggards: maLaggards.map((item) => item.name),
    maLaggardRatio,
    maCount: subMAs.length,
    structureZeroCount,
    declineCount,
    severeSignalCount,
    highRiskEligible,
    hardRulesApplied,
    totalRelationsTrendLabel: describeTrend(delta.totalRelations || 0),
    targetCoverageLevel: targetCoverageBand.level,
    totalVisitLevel: totalVisitBand.level,
    totalUpdateLevel: totalUpdateBand.level,
    targetUpdateLevel: targetUpdateBand.level,
    structureLevel,
  }

  return { metrics }
}

function createItem(text: string, source: string, key: string, dimension: string, priority: number): AiInsightItem {
  return {
    text,
    source: toInsightSource(source),
    key,
    dimension,
    priority,
  }
}

function buildSignalPack(input: RegionDashboardAiInput, metrics: InsightMetrics): InsightSignalPack {
  const baseWeak = metrics.totalUpdate < 0.50 || metrics.totalVisit < 0.40
  const structureGap = metrics.structureZeroCount > 0 || metrics.targetCoverage < 0.55 || metrics.criticalEmpty.length > 0
  const channelGap = metrics.mediaRatio < 0.15 || metrics.assocRatio < 0.15
  const townGap = metrics.townRatio < 0.08
  const baseVsTargetGap = metrics.tgtUpdate - metrics.totalUpdate >= 0.20
  const trendWeak = metrics.highRiskEligible || metrics.declineCount >= 2
  const trendStable = metrics.declineCount === 0
  const updateTarget = clampInt(Math.max(metrics.totalUpdate + 0.18, 0.60) * 100, 60, 75)
  const targetCoverageTarget = clampInt(Math.max(metrics.targetCoverage + 0.15, 0.70) * 100, 70, 85)
  const visitTarget = clampInt(Math.max(metrics.totalVisit + 0.18, 0.55) * 100, 55, 70)
  const structureZeroTarget = Math.max(0, metrics.structureZeroCount - 1)

  return {
    overview: {
      key: 'overall_status',
      label: 'overallStatus',
      type: 'analysis',
      dimension: 'Overview',
      priority: 0,
      maxLen: 224,
      claim:
        metrics.riskLabel === 'Healthy'
          ? 'Overall in the healthy range'
          : metrics.highRiskEligible && metrics.healthScore < 60
            ? 'Overall in the high-risk range'
            : 'Overall in the controllable medium-risk range',
      evidence:
        metrics.riskLabel === 'Healthy'
          ? 'key maintenance, base engagement and structure are roughly balanced'
          : metrics.tgtUpdate >= 0.70 && metrics.totalUpdate < 0.50
            ? 'key maintenance is holding, but base updates and coverage are weak'
            : metrics.highRiskEligible && metrics.healthScore < 60
              ? 'base engagement, coverage and trend are all weakening'
              : 'the base has weak spots, but core metrics are not declining together',
      reasoning:
        metrics.riskLabel === 'Healthy'
          ? 'focus can shift to local reinforcement and filling structural gaps'
          : metrics.highRiskEligible && metrics.healthScore < 60
            ? 'progress on key matters will keep being constrained'
            : metrics.tgtUpdate >= 0.70 && metrics.totalUpdate < 0.50
              ? 'fixing the basics this period keeps risk from growing'
              : 'there is still a window for targeted fixes',
      keywords: [
        [metrics.riskLabel === 'Healthy' ? 'Healthy' : metrics.highRiskEligible && metrics.healthScore < 60 ? 'High Risk' : 'Medium Risk'],
        ['base', 'key', 'structur', 'trend'],
      ],
    },
    notes: {
      stabilityNote: {
        key: 'stabilityNote',
        label: 'stabilityNote',
        type: 'analysis',
        dimension: 'Execution',
        priority: 1,
        maxLen: 192,
        claim: trendWeak ? 'The trend is under pressure' : trendStable ? 'The trend has largely held' : 'The trend is still manageable',
        evidence: trendWeak ? 'total relationships and key maintenance metrics are not providing support' : 'core metrics are not declining together' ,
        reasoning: trendWeak ? 'if fixes are delayed, pressure will keep building next period' : 'there is still a window to fix things',
        keywords: [['trend'], ['metric', 'maint', 'total relationships', 'engag'], ['pressure', 'window', 'build', 'risk', 'accumulat', 'keep', 'worsen']],
      },
      completenessNote: {
        key: 'completenessNote',
        label: 'completenessNote',
        type: 'analysis',
        dimension: 'Structure',
        priority: 2,
        maxLen: 200,
        claim: structureGap ? 'The structure still has weak spots' : 'The structure is broadly usable',
        evidence: structureGap ? 'coverage and structural completeness are not providing enough support' : 'segments show no obvious gaps',
        reasoning: structureGap ? 'the response range will be limited when new issues come up' : 'reinforcement can focus on specific areas',
        keywords: [['structur'], ['coverage', 'completeness', 'categor', 'segment'], ['response', 'focus', 'specific', 'limit', 'room', 'concentrat']],
      },
      executionNote: {
        key: 'executionNote',
        label: 'executionNote',
        type: 'analysis',
        dimension: 'Organization',
        priority: 3,
        maxLen: 216,
        claim: baseWeak ? 'Base execution is weak' : baseVsTargetGap ? 'Execution pace is uneven' : 'Execution pace is consistent',
        evidence: baseWeak ? 'total visits and total updates have no steady rhythm' : baseVsTargetGap ? 'key relationships are executed much faster than the overall portfolio' : 'key and overall relationship execution are in step',
        reasoning: baseWeak ? 'management attention tends to stay on key contacts' : baseVsTargetGap ? 'the team can deliver on key contacts but will struggle to scale it to the whole portfolio' : 'progress is easier to replicate',
        keywords: [['execut', 'maint', 'engag'], ['overall', 'key relationship', 'total update', 'target', 'total fresh'], ['scale', 'pace', 'contact']],
      },
    },
    critical: [
      {
        key: 'base_maintenance',
        label: 'critical[0]',
        type: 'analysis',
        dimension: 'Execution',
        priority: 1,
        maxLen: 208,
        claim: baseWeak ? 'Base maintenance is weak' : 'Base maintenance needs to speed up',
        evidence: baseWeak ? 'neither total updates nor total engagement are providing support' : 'work on the overall portfolio has not caught up with key relationships',
        reasoning: baseWeak ? 'existing issues will surface together later' : 'things are likely to slip when scaling up',
        keywords: [['overall', 'base relationship', 'portfolio'], ['total update', 'total visit', 'basic', 'total fresh', 'total engag'], ['surface', 'slip', 'progress', 'pressure', 'backlog', 'lag', 'reactive', 'limit']],
      },
      {
        key: 'coverage_support',
        label: 'critical[1]',
        type: 'analysis',
        dimension: 'Structure',
        priority: 2,
        maxLen: 216,
        claim: structureGap ? 'Coverage support is insufficient' : 'Coverage needs more depth',
        evidence: structureGap ? 'target coverage and structural completeness are not providing enough support' : 'target coverage has a base, but the structure is still uneven',
        reasoning: structureGap ? 'there will not be enough relationships to call on when priorities shift' : 'there is little slack when work spans several issues',
        keywords: [['coverage'], ['key coverage', 'structural completeness', 'structure', 'target coverage'], ['relationships to call on', 'slack', 'progress', 'enough', 'limit', 'little', 'tight']],
      },
      {
        key: 'trend_pressure',
        label: 'critical[2]',
        type: 'analysis',
        dimension: 'Trend',
        priority: 3,
        maxLen: 216,
        claim: trendWeak ? 'The trend is starting to weaken' : baseVsTargetGap ? 'Key and base work are out of step' : 'Fixes need to start earlier',
        evidence: trendWeak ? 'total relationships and key execution metrics are declining together' : baseVsTargetGap ? 'key relationship completion is far ahead of the overall portfolio' : 'core metrics are not worsening together, but weak spots remain',
        reasoning: trendWeak ? 'risk will turn from a temporary dip into sustained pressure' : baseVsTargetGap ? 'local wins will be hard to turn into broad results' : 'if the team keeps waiting, pressure will rise next cycle',
        keywords: [['trend', 'fix', 'key'], ['declin', 'weak', 'base maintenance', 'base engag'], ['pressure', 'result', 'cycle']],
      },
    ],
    potential: [
      {
        key: 'structure_gap',
        label: 'potential[0]',
        type: 'analysis',
        dimension: 'Structure',
        priority: 1,
        maxLen: 208,
        claim: metrics.structureZeroCount > 0 ? 'Some structural categories are still empty' : 'Structural slack is still limited',
        evidence: metrics.structureZeroCount > 0 ? 'structural completeness is not fully in place' : 'there are no obvious gaps, but the structure lacks depth',
        reasoning: metrics.structureZeroCount > 0 ? 'the response range will narrow when issues shift suddenly' : 'there is not enough buffer to run several matters in parallel',
        keywords: [['structur'], ['gap', 'completeness', 'depth'], ['response', 'buffer', 'issue', 'limit', 'room', 'shift', 'slack']],
      },
      {
        key: 'channel_gap',
        label: 'potential[1]',
        type: 'analysis',
        dimension: 'Structure',
        priority: 2,
        maxLen: 200,
        claim: channelGap ? 'External channels are narrow' : 'External reach is average',
        evidence: channelGap ? 'support on the media or association side is weak' : 'external channels have no clear redundancy yet',
        reasoning: channelGap ? 'amplifying cases and outside coordination will be limited' : 'room needs to be kept for later outreach and joint work',
        keywords: [['external'], ['media', 'association', 'channel'], ['coordinat', 'amplif', 'joint']],
      },
      {
        key: 'town_or_base_gap',
        label: 'potential[2]',
        type: 'analysis',
        dimension: 'Structure',
        priority: 3,
        maxLen: 208,
        claim: townGap ? 'Grassroots reach is weak' : baseVsTargetGap ? 'The overall portfolio lacks depth' : 'Structural reinforcement should start early',
        evidence: townGap ? 'support at the local reach level is insufficient' : baseVsTargetGap ? 'key contacts are better maintained than the overall portfolio' : 'the current portfolio supports daily work, but with little slack',
        reasoning: townGap ? 'on-the-ground coordination tends to stall at the last step' : baseVsTargetGap ? 'local wins will struggle to turn into broad results' : 'new tasks will crowd out existing maintenance capacity',
        keywords: [['grassroots', 'portfolio', 'reinforcement', 'Junior', 'overall'], ['Junior', 'key contact', 'slack'], ['coordinat', 'result', 'maintenance capacity', 'limit', 'crowd']],
      },
    ],
    strengths: [
      {
        key: 'strength_target_update',
        label: 'strengths[0]',
        type: 'analysis',
        dimension: 'Strength',
        priority: 1,
        maxLen: 200,
        claim: metrics.tgtUpdate >= 0.75 ? 'Key maintenance is still in hand' : 'The key portfolio is still usable',
        evidence: metrics.tgtUpdate >= 0.75 ? 'key relationship updates remain in a workable range' : 'key relationship execution has not broken down',
        reasoning: metrics.tgtUpdate >= 0.75 ? 'key matters do not have to start from scratch' : 'fixes still have something to build on',
        keywords: [['key', 'key relationship', 'target'], ['update', 'maint', 'fresh', 'engag'], ['progress', 'build on', 'scratch']],
      },
      {
        key: 'strength_coverage',
        label: 'strengths[1]',
        type: 'analysis',
        dimension: 'Strength',
        priority: 2,
        maxLen: 200,
        claim: metrics.targetCoverage >= 0.70 ? 'The base of key relationships is intact' : 'The relationship portfolio has stopped shrinking',
        evidence: metrics.targetCoverage >= 0.70 ? 'target coverage has held' : 'total relationships and coverage are not declining together',
        reasoning: metrics.targetCoverage >= 0.70 ? 'key matters will not have to start from scratch' : 'current fixes do not need to rebuild overall scale first',
        keywords: [['portfolio', 'key relationship', 'coverage', 'target'], ['key coverage', 'total relationships', 'target coverage'], ['scratch', 'scale', 'progress']],
      },
      {
        key: 'strength_window',
        label: 'strengths[2]',
        type: 'analysis',
        dimension: 'Strength',
        priority: 3,
        maxLen: 200,
        claim: metrics.declineCount === 0 ? 'Risk has stopped growing' : metrics.structureZeroCount === 0 ? 'The structural base is still in place' : 'The window for fixes is still open',
        evidence: metrics.declineCount === 0 ? 'core metrics are not declining together' : metrics.structureZeroCount === 0 ? 'segments have no large gaps' : 'current issues are still concentrated in a few weak spots',
        reasoning: metrics.declineCount === 0 ? 'the current window suits targeted fixes' : metrics.structureZeroCount === 0 ? 'reinforcement can be concentrated' : 'the cost of fixing has not spread yet',
        keywords: [['risk', 'structur', 'fix'], ['core metric', 'key categor', 'weak spot', 'segment'], ['window', 'concentrat', 'cost', 'opportunit', 'room', 'focus']],
      },
    ],
    actions: [
      {
        key: 'action_update',
        label: 'actions[0]',
        type: 'action',
        dimension: 'Action',
        priority: 1,
        maxLen: 232,
        claim: 'Region leads fix base updates first',
        evidence: 'total freshness and total engagement are both weak',
        reasoning: `Within 4 weeks, raise the total freshness to ${updateTarget}%`,
        keywords: [['region lead', 'update', 'lead', 'region', 'fresh'], ['total update', 'total visit', 'total fresh', 'total engag'], ['4 weeks', `${updateTarget}%`, 'update rate', 'freshness']],
      },
      {
        key: 'action_structure',
        label: 'actions[1]',
        type: 'action',
        dimension: 'Action',
        priority: 2,
        maxLen: 240,
        claim: metrics.structureZeroCount > 0 ? 'Fill structural gaps at the same time' : 'Deepen target coverage at the same time',
        evidence: metrics.structureZeroCount > 0 ? 'some structural categories are still uncovered' : 'target coverage does not yet provide steady support',
        reasoning:
          metrics.structureZeroCount > 0
            ? `Within 45 days, cut structural gaps to ${structureZeroTarget} or fewer`
            : `Within 6 weeks, raise the target coverage to ${targetCoverageTarget}%`,
        keywords: [['fill', 'deepen'], ['structur', 'key coverage', 'target coverage'], ['45 days', '6 weeks', `${structureZeroTarget} or fewer`, `${targetCoverageTarget}%`]],
      },
      {
        key: 'action_stabilize',
        label: 'actions[2]',
        type: 'action',
        dimension: 'Action',
        priority: 3,
        maxLen: 240,
        claim: trendWeak ? 'Stop the decline this period' : 'Bring base visits back on pace',
        evidence: trendWeak ? 'several core metrics are weakening together' : 'base engagement has not kept up with key maintenance',
        reasoning: trendWeak ? 'Within 6 weeks, bring total relationships and the total freshness at least back to flat' : `Within 6 weeks, raise total engagement to ${visitTarget}%`,
        keywords: [['stop the decline', 'base visit'], ['core metric', 'base maintenance', 'base engag'], ['6 weeks', 'flat', `${visitTarget}%`]],
      },
    ],
  }
}

function buildFallbackText(slot: InsightSlot) {
  if (slot.type === 'action') {
    return `${slot.claim}; ${slot.evidence}; ${slot.reasoning}.`
  }
  return `${slot.claim}; ${slot.evidence}; so ${slot.reasoning}.`
}

function slotHint(slot: InsightSlot) {
  const tail = slot.type === 'action' ? slot.reasoning : `so ${slot.reasoning}`
  return `${slot.label}: Claim=${slot.claim}; Evidence=${slot.evidence}; ${slot.type === 'action' ? 'Target' : 'Consequence'}=${tail}`
}

function buildInsightPrompt(
  input: RegionDashboardAiInput,
  metrics: InsightMetrics,
  signals: InsightSignalPack,
  feedback?: { issues: string[]; previous?: InsightDraft },
) {
  const slotLines = [
    slotHint(signals.overview),
    slotHint(signals.notes.stabilityNote),
    slotHint(signals.notes.completenessNote),
    slotHint(signals.notes.executionNote),
    ...signals.critical.map(slotHint),
    ...signals.potential.map(slotHint),
    ...signals.strengths.map(slotHint),
    ...signals.actions.map(slotHint),
  ]

  const fixSection = feedback?.issues?.length
    ? `Your last output had problems. Fix only these points:\n${feedback.issues.map((item, index) => `${index + 1}. ${item}`).join('\n')}\n`
    : ''
  const previousSection = feedback?.previous
    ? `Previous JSON:\n${JSON.stringify(feedback.previous, null, 2)}\n`
    : ''

  const hardRuleSection = metrics.hardRulesApplied.length
    ? metrics.hardRulesApplied.map((item) => `- ${item}`).join('\n')
    : '- No extra hard-rule adjustments this time'
  const quality = input.dataQuality
  const missingEntries = quality
    ? [
        ['City', quality.missing.city],
        ['Segment', quality.missing.targetCategory],
        ['Title', quality.missing.contactTitle],
        ['Owner org', quality.missing.maintainerOrg],
        ['Last visit date', quality.missing.latestInteractionDate],
        ['Last confirmed date', quality.missing.lastConfirmedAt],
      ].filter(([, count]) => Number(count) > 0)
    : []
  const qualitySection = quality
    ? `\nData quality: ${quality.totalRecords} records, key field completeness ${Math.round(quality.completeRate * 100)}%. ${
        missingEntries.length
          ? `Missing fields: ${missingEntries.map(([label, count]) => `${label} (${count})`).join(', ')}. Any judgment that depends on missing fields must be downgraded to "to be confirmed once filled in"; do not state it as a firm conclusion.`
          : 'Key fields are complete.'
      }\n`
    : ''

  return `You are Orbit, the region performance analyst for Interorbit, a relationship management system. The score and risk level have already been set by the rule engine. You cannot change the score or start a separate assessment. Your only job is to turn the rule conclusions into language leadership wants to read.

Subject: ${input.regionName}
Period: ${input.periodLabel}
Rule score: ${metrics.healthScore}
Rule level: ${metrics.riskLabel}

Rule readings:
- Total relationship change: ${metrics.totalRelationsTrendLabel}
- Target coverage rate: ${metrics.targetCoverageLevel}
- Total engagement: ${metrics.totalVisitLevel}
- Total freshness: ${metrics.totalUpdateLevel}
- Target freshness: ${metrics.targetUpdateLevel}
- Structural completeness: ${metrics.structureLevel}
- Several metrics declining together: ${metrics.declineCount >= 2 ? 'Yes' : 'No'}
- High-risk triggered: ${metrics.highRiskEligible ? 'Yes' : 'No'}
- Strict rules:
${hardRuleSection}
${qualitySection}

Writing requirements:
1. Every item must combine several metrics into one judgment. Never draw a conclusion from a single metric.
2. Analysis items must not repeat numbers, percentages, scores or period-over-period figures. Action items may state concrete target numbers and deadlines.
3. Do not invent departments, lists or subcategories that are not in the input. When unsure, use general terms such as "base engagement" or "external channels".
4. Write every item in three parts separated by semicolons:
   - Analysis format: [combined judgment]; [supporting evidence]; [consequence or impact]
   - Action format: [specific action]; [why this action]; [deadline or verifiable target]
   - In analysis items the third part introduces the consequence and starts with a connector such as "so", "otherwise", "this way", "as a result" or "this will". Vary the pattern between items.
5. Tone: an internal leadership briefing. Restrained, decisive and direct. No exaggeration, slogans or filler.
6. Never use: optimize, closed loop, leverage, synergy, holistic improvement, well-structured, may, might, possibly, perhaps, collapse, out of control.
7. strengths lists only real strengths; never repackage a problem as a strength. critical has at most 3 items. potential must not repeat critical. Vary the wording between items instead of reusing one sentence pattern.
8. Keep each item to one sentence of at most about 30 words.

${fixSection}${previousSection}Fixed slots (write in the direction each hint points; do not copy the hint word for word):
${slotLines.join('\n')}

Output JSON only, with no explanation and no Markdown:
{
  "overallStatus":"...",
  "stabilityNote":"...",
  "completenessNote":"...",
  "executionNote":"...",
  "critical":["...","...","..."],
  "potential":["...","...","..."],
  "strengths":["...","...","..."],
  "actions":["...","...","..."]
}`
}

function arrField(value: unknown, limit: number) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && !!item.trim()).slice(0, limit)
    : []
}

const CONSEQUENCE_RE = /^(so|otherwise|this way|as a result|this will|which means|that means|then)\b/i

function capitalize(text: string) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text
}

function normalizeSentence(text: string, kind: 'analysis' | 'action') {
  let normalized = trimText(text)
    .replace(/[“”"]/g, '')
    .replace(/\s*[|｜；;]+\s*/g, '; ')

  if (!normalized) return ''

  normalized = normalized.replace(/[.!?。！？]+$/g, '')
  normalized = normalized.replace(/\b(Claim|Evidence|Consequence|Target)=/gi, '')
  normalized = normalized.replace(/,?\s+(because|since|as shown by)\s+/i, '; ')

  if (kind !== 'action') {
    normalized = normalized.replace(/,\s+(so|otherwise|as a result|this will|which means)\s+/i, '; $1 ')
  }

  let parts = normalized.split(';').map((item) => item.trim()).filter(Boolean)
  if (parts.length > 3) {
    parts = [parts[0], parts[1], parts.slice(2).join(', ')]
  }

  if (kind !== 'action' && parts.length === 3 && !CONSEQUENCE_RE.test(parts[2])) {
    parts[2] = `so ${parts[2].replace(/^[,，]\s*/, '')}`
  }

  if (parts.length) parts[0] = capitalize(parts[0])
  return parts.length ? `${parts.join('; ')}.` : ''
}

function splitTriplet(text: string) {
  return trimText(text.replace(/[.!?]+$/g, '')).split(';').map((item) => item.trim()).filter(Boolean)
}

function matchesKeywords(text: string, groups: string[][]) {
  if (!groups.length) return true
  const haystack = text.toLowerCase()
  return groups.every((group) => group.some((token) => token && haystack.includes(token.toLowerCase())))
}

const BAD_WORDS_RE = /\b(optimi[sz]e|optimi[sz]ation|closed[- ]loop|leverage|synergy|holistic|well[- ]structured|needs attention|evenly distributed|collapse|out of control|may|might|possibly|perhaps)\b/i
const FAKE_IMPACT_RE = /\baffect(s|ing)?\b[^.,;]{0,30}\b(efficiency|depth|quality|capability|level)\b/i
const ANALYSIS_NUM_RE = /([0-9]+(\.[0-9]+)?\s*(%|pt|pts|points?|records?|items?|offices?|people))|\b(QoQ|YoY|quarter-over-quarter|year-over-year)\b|([+\-]\s*[0-9])/i
const ACTION_TIME_RE = /(Q[1-4]|[0-9]+\s*(days?|weeks?|months?|years?)|half a year|this quarter|end of (the )?(month|week|quarter)|this week)/i
const ACTION_TARGET_RE = /([0-9]+\s*(%|pt|pts|records?|items?|offices?|people|or fewer))|\b(raise|bring|lift|push|cut|reduce|keep|hold|stop the decline|back to flat)\b/i

function validateSlotText(text: string, slot: InsightSlot) {
  const normalized = normalizeSentence(text, slot.type)
  if (!normalized) return { valid: false, reasons: ['empty'], text: '' }

  const segments = splitTriplet(normalized)
  if (segments.length !== 3) return { valid: false, reasons: ['not three parts'], text: normalized }
  if (slot.type !== 'action' && !CONSEQUENCE_RE.test(segments[2])) {
    return { valid: false, reasons: ['third part has no consequence'], text: normalized }
  }
  if (slot.type === 'action') {
    if (!ACTION_TIME_RE.test(segments[2])) return { valid: false, reasons: ['action has no deadline'], text: normalized }
    if (!ACTION_TARGET_RE.test(segments[2])) return { valid: false, reasons: ['action has no target'], text: normalized }
  } else if (ANALYSIS_NUM_RE.test(normalized)) {
    return { valid: false, reasons: ['analysis contains numbers'], text: normalized }
  }
  if (BAD_WORDS_RE.test(normalized)) return { valid: false, reasons: ['filler words'], text: normalized }
  if (FAKE_IMPACT_RE.test(normalized)) return { valid: false, reasons: ['vague consequence'], text: normalized }
  if (slot.maxLen && normalized.length > slot.maxLen) return { valid: false, reasons: ['too long'], text: normalized }
  if (!matchesKeywords(normalized, slot.keywords)) return { valid: false, reasons: ['misses the slot signal'], text: normalized }
  return { valid: true, reasons: [], text: normalized }
}

function buildSlotGroups(signals: InsightSignalPack) {
  return {
    overview: [{ ...signals.overview, field: 'overallStatus' as const }],
    notes: [
      { ...signals.notes.stabilityNote, field: 'stabilityNote' as const },
      { ...signals.notes.completenessNote, field: 'completenessNote' as const },
      { ...signals.notes.executionNote, field: 'executionNote' as const },
    ],
    critical: signals.critical.map((item, index) => ({ ...item, field: 'critical' as const, index })),
    potential: signals.potential.map((item, index) => ({ ...item, field: 'potential' as const, index })),
    strengths: signals.strengths.map((item, index) => ({ ...item, field: 'strengths' as const, index })),
    actions: signals.actions.map((item, index) => ({ ...item, field: 'actions' as const, index })),
  }
}

function getSlotValue(draft: InsightDraft | null | undefined, slot: InsightSlot) {
  if (!draft || !slot.field) return ''
  if (
    slot.field === 'overallStatus'
    || slot.field === 'stabilityNote'
    || slot.field === 'completenessNote'
    || slot.field === 'executionNote'
  ) {
    return draft[slot.field]
  }
  const list = Array.isArray(draft[slot.field]) ? draft[slot.field] : []
  return list[slot.index || 0] || ''
}

function collectRepairIssues(draft: InsightDraft, slotGroups: ReturnType<typeof buildSlotGroups>) {
  const issues: string[] = []
  const slots = [
    ...slotGroups.overview,
    ...slotGroups.notes,
    ...slotGroups.critical,
    ...slotGroups.potential,
    ...slotGroups.strengths,
    ...slotGroups.actions,
  ]

  for (const slot of slots) {
    const checked = validateSlotText(getSlotValue(draft, slot), slot)
    if (!checked.valid) issues.push(`${slot.label}: ${checked.reasons.join(', ')}`)
  }

  return issues
}

async function requestInsightDraft(
  prompt: string,
  opts: AnalyzeRegionInsightOptions,
): Promise<InsightDraftResponse | AiClientError> {
  const response = await requestAiJson<InsightDraft>({
    prompt,
    model: opts.model,
    timeoutMs: opts.timeoutMs,
    scope: 'insight',
  })

  if (!response.ok) return response.error

  return {
    draft: {
      overallStatus: typeof response.data.overallStatus === 'string' ? response.data.overallStatus : '',
      stabilityNote: typeof response.data.stabilityNote === 'string' ? response.data.stabilityNote : '',
      completenessNote: typeof response.data.completenessNote === 'string' ? response.data.completenessNote : '',
      executionNote: typeof response.data.executionNote === 'string' ? response.data.executionNote : '',
      critical: arrField(response.data.critical, 3),
      potential: arrField(response.data.potential, 3),
      strengths: arrField(response.data.strengths, 3),
      actions: arrField(response.data.actions, 3),
    },
    _rawResponse: response.rawResponse,
    _model: response.model,
  }
}

function pickBestCandidate(
  slot: InsightSlot,
  candidates: Array<{ draft: InsightDraft; source: string }>,
  warnings: string[],
) {
  const localWarnings: string[] = []
  for (const candidate of candidates) {
    const checked = validateSlotText(getSlotValue(candidate.draft, slot), slot)
    if (checked.valid) return { text: checked.text, source: candidate.source }
    if (checked.text) localWarnings.push(`${candidate.source} ${slot.label} ${checked.reasons.join(', ')}`)
  }
  warnings.push(...localWarnings)
  return { text: buildFallbackText(slot), source: 'Rule fallback' }
}

function buildFinalInsight(
  bundle: { primary?: InsightDraftResponse | AiClientError | null; revised?: InsightDraftResponse | AiClientError | null },
  input: RegionDashboardAiInput,
  metrics: InsightMetrics,
): FinalInsightBundle {
  const signals = buildSignalPack(input, metrics)
  const slotGroups = buildSlotGroups(signals)
  const candidates: Array<{ draft: InsightDraft; source: string }> = []

  if (isInsightDraftResponse(bundle.revised)) {
    candidates.push({ draft: bundle.revised.draft, source: 'AI rewrite' })
  }
  if (isInsightDraftResponse(bundle.primary)) {
    candidates.push({ draft: bundle.primary.draft, source: 'AI generated' })
  }

  const warnings: string[] = []
  const final: FinalInsightBundle = {
    overallStatus: '',
    stabilityNote: '',
    completenessNote: '',
    executionNote: '',
    critical: [],
    potential: [],
    strengths: [],
    actions: [],
    _model:
      (isInsightDraftResponse(bundle.revised) ? bundle.revised._model : null)
      || (isInsightDraftResponse(bundle.primary) ? bundle.primary._model : null)
      || null,
    _error:
      (bundle.revised && '_error' in bundle.revised ? bundle.revised._error || '' : '')
      || (bundle.primary && '_error' in bundle.primary ? bundle.primary._error || '' : ''),
    _parseError:
      (bundle.revised && '_parseError' in bundle.revised ? !!bundle.revised._parseError : false)
      || (bundle.primary && '_parseError' in bundle.primary ? !!bundle.primary._parseError : false),
    _warnings: warnings,
    _fallback: false,
  }

  for (const slot of slotGroups.overview) {
    const choice = pickBestCandidate(slot, candidates, warnings)
    if (slot.field) {
      final[slot.field] = choice.text
      if (choice.source === 'Rule fallback') final._fallback = true
    }
  }
  for (const slot of slotGroups.notes) {
    const choice = pickBestCandidate(slot, candidates, warnings)
    if (slot.field) {
      final[slot.field] = choice.text
      if (choice.source === 'Rule fallback') final._fallback = true
    }
  }
  for (const slot of slotGroups.critical) {
    const choice = pickBestCandidate(slot, candidates, warnings)
    final.critical.push(createItem(choice.text, choice.source, slot.key, slot.dimension, slot.priority))
    if (choice.source === 'Rule fallback') final._fallback = true
  }
  for (const slot of slotGroups.potential) {
    const choice = pickBestCandidate(slot, candidates, warnings)
    final.potential.push(createItem(choice.text, choice.source, slot.key, slot.dimension, slot.priority))
    if (choice.source === 'Rule fallback') final._fallback = true
  }
  for (const slot of slotGroups.strengths) {
    const choice = pickBestCandidate(slot, candidates, warnings)
    final.strengths.push(createItem(choice.text, choice.source, slot.key, slot.dimension, slot.priority))
    if (choice.source === 'Rule fallback') final._fallback = true
  }
  for (const slot of slotGroups.actions) {
    const choice = pickBestCandidate(slot, candidates, warnings)
    final.actions.push(createItem(choice.text, choice.source, slot.key, slot.dimension, slot.priority))
    if (choice.source === 'Rule fallback') final._fallback = true
  }

  return final
}

async function callInsightAI(
  input: RegionDashboardAiInput,
  metrics: InsightMetrics,
  opts: AnalyzeRegionInsightOptions,
) {
  const signals = buildSignalPack(input, metrics)
  const slotGroups = buildSlotGroups(signals)
  const primaryPrompt = buildInsightPrompt(input, metrics, signals)
  const primary = await requestInsightDraft(primaryPrompt, opts)

  let revised: InsightDraftResponse | AiClientError | null = null
  if (isInsightDraftResponse(primary)) {
    const repairIssues = collectRepairIssues(primary.draft, slotGroups)
    if (repairIssues.length) {
      const repairPrompt = buildInsightPrompt(input, metrics, signals, {
        issues: repairIssues,
        previous: primary.draft,
      })
      revised = await requestInsightDraft(repairPrompt, opts)
    }
  }

  return buildFinalInsight({ primary, revised }, input, metrics)
}

export async function analyzeRegionInsight(
  input: RegionDashboardAiInput,
  opts: AnalyzeRegionInsightOptions = {},
): Promise<AiInsightResponse> {
  const dataQuality = assessInsightDataQuality(input)
  if (!dataQuality.scorable) {
    return buildUnscorableInsight(input, dataQuality.reasons)
  }

  const { metrics } = computeInsightMetrics(input)
  const final = opts.noAI
    ? buildFinalInsight({}, input, metrics)
    : await callInsightAI(input, metrics, opts)

  return {
    success: true,
    data: {
      summary: {
        healthScore: metrics.healthScore,
        riskLabel: metrics.riskLabel,
        riskEmoji: metrics.riskEmoji,
        overallStatus: final.overallStatus,
        stabilityLabel: metrics.stabilityLabel,
        completenessLabel: metrics.completenessLabel,
        executionLabel: metrics.executionLabel,
        stabilityNote: final.stabilityNote,
        completenessNote: final.completenessNote,
        executionNote: final.executionNote,
        totalRelations: metrics.totalRelations,
        targetCoverage: metrics.targetCoverage,
        visitCoverage: metrics.totalVisit,
        updateCoverage: metrics.totalUpdate,
        targetVisitCoverage: metrics.tgtVisit,
        targetUpdateCoverage: metrics.tgtUpdate,
      },
      critical: final.critical,
      potential: final.potential,
      strengths: final.strengths,
      actions: final.actions,
    },
    meta: {
      usedModel: final._model,
      warnings: [
        ...final._warnings,
        ...(final._error ? [final._error] : []),
        ...(final._parseError ? ['AI insight response was malformed; fell back to rule-based text'] : []),
      ],
      fallback: final._fallback || !final._model,
      generatedAt: nowLocal().toISOString(),
    },
  }
}
