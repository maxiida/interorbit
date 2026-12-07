import type { AiClassifyRequest, AiClassifyResponse, AiClassifyResult, AiSource } from '@/lib/ai/types'
import { requestAiJson, type AiClientError } from '@/server/ai/shared/apiClient'
import {
  runClassificationRules,
  type ClassificationRuleContext,
  type ClassificationRuleInput,
  type ClassificationRuleResult,
} from './rules'
import {
  buildClassificationPrompt,
  ADMIN_LEVEL_OPTIONS,
  RELATION_TYPE_OPTIONS,
  TITLE_LEVEL_OPTIONS,
} from './promptConfig'

export const INSUFFICIENT_INFO_LABEL = 'Not Enough Info'

interface AnalyzeRecordClassificationOptions extends ClassificationRuleContext {
  noAI?: boolean
  model?: string
  timeoutMs?: number
}

interface ParsedAiClassification {
  orgNature?: string | null
  relationCandidates?: string[] | null
  targetCandidates?: string[] | null
  adminLevelHint?: string | null
  titleLevelHint?: string | null
  classificationStatus?: 'SUCCESS' | 'AI_INFO_ANOMALY' | null
  reason?: string | null
}

interface SanitizedAiClassification {
  orgNature?: string | null
  relationCandidates: string[]
  targetCandidates: string[]
  adminLevelHint: string | null
  titleLevelHint: string | null
  classificationStatus: 'SUCCESS' | 'AI_INFO_ANOMALY'
  reason?: string | null
  _model: string | null
  _rawResponse: string
  _error?: string
  _parseError?: boolean
}

function isSanitizedAiClassification(
  value: SanitizedAiClassification | AiClientError | null,
): value is SanitizedAiClassification {
  return !!value && !('_error' in value) && !('_parseError' in value)
}

export const DEFAULT_TARGET_OPTIONS = [
  'State & Local Government',
  'Industry Regulators',
  'Economic Development Agencies',
  'Consumer Protection & Trade',
  'Public Works & City Services',
  'Emergency Management & Safety',
  'Tax Authorities',
  'Law Enforcement & Courts',
  'Environmental Agencies',
  'Community & Neighborhood Organizations',
  'Communications & Public Affairs',
  'State & Regional Media ≥3',
  'Local Media ≥3',
  'National Media ≥3',
  'Business Media ≥2',
  'Creators & KOLs ≥3',
  'Trade Associations',
  'Chambers of Commerce',
  'Universities & Think Tanks',
  'Business Alliances & Coalitions',
  'Industry Experts',
  'Other',
] as const

const TARGET_SYNONYM_CANDIDATES: Record<string, string[]> = {
  'Local Government': ['State & Local Government'],
  'State Government': ['State & Local Government'],
  'City Government': ['State & Local Government'],
  'County Government': ['State & Local Government'],
  'Regulators': ['Industry Regulators'],
  'Industry Regulator': ['Industry Regulators'],
  'Economic Development': ['Economic Development Agencies'],
  'Consumer Protection': ['Consumer Protection & Trade'],
  'Public Works': ['Public Works & City Services'],
  'City Services': ['Public Works & City Services'],
  'Emergency Management': ['Emergency Management & Safety'],
  'Fire Department': ['Emergency Management & Safety'],
  'Tax Authority': ['Tax Authorities'],
  'Law Enforcement': ['Law Enforcement & Courts'],
  'Courts': ['Law Enforcement & Courts'],
  'Police': ['Law Enforcement & Courts'],
  'Environmental Agency': ['Environmental Agencies'],
  'Community Organizations': ['Community & Neighborhood Organizations'],
  'Neighborhood Organizations': ['Community & Neighborhood Organizations'],
  'Public Affairs': ['Communications & Public Affairs'],
  'National Media': ['National Media ≥3'],
  'State Media': ['State & Regional Media ≥3'],
  'Regional Media': ['State & Regional Media ≥3'],
  'Local Media': ['Local Media ≥3'],
  'Business Media': ['Business Media ≥2'],
  'Financial Media': ['Business Media ≥2'],
  'Creators': ['Creators & KOLs ≥3'],
  'KOLs': ['Creators & KOLs ≥3'],
  'Influencers': ['Creators & KOLs ≥3'],
  'Trade Association': ['Trade Associations'],
  'Chamber of Commerce': ['Chambers of Commerce'],
  'Universities': ['Universities & Think Tanks'],
  'Think Tanks': ['Universities & Think Tanks'],
  'Business Alliances': ['Business Alliances & Coalitions'],
  'Experts': ['Industry Experts'],
  'Needs Manual Review': [INSUFFICIENT_INFO_LABEL],
  'Unknown': [INSUFFICIENT_INFO_LABEL],
}

function listMissing(ruleResult: ClassificationRuleResult) {
  const missing: Array<keyof AiClassifyResult> = []

  if (!ruleResult.stakeholderType || ruleResult.confidence.stakeholderType < 0.6) missing.push('stakeholderType')
  if (!ruleResult.targetCategoryList || ruleResult.confidence.targetCategoryList < 0.6) missing.push('targetCategoryList')
  if (!ruleResult.adminLevel || ruleResult.confidence.adminLevel < 0.6) missing.push('adminLevel')
  if (!ruleResult.titleLevel || ruleResult.confidence.titleLevel < 0.6) missing.push('titleLevel')

  return missing
}

const GOVERNMENT_TARGETS = new Set([
  'State & Local Government',
  'Industry Regulators',
  'Economic Development Agencies',
  'Consumer Protection & Trade',
  'Public Works & City Services',
  'Emergency Management & Safety',
  'Tax Authorities',
  'Law Enforcement & Courts',
  'Environmental Agencies',
  'Community & Neighborhood Organizations',
  'Communications & Public Affairs',
])

const MEDIA_TARGETS = new Set([
  'State & Regional Media ≥3',
  'Local Media ≥3',
  'National Media ≥3',
  'Business Media ≥2',
  'Creators & KOLs ≥3',
])

const ASSOCIATION_TARGETS = new Set([
  'Trade Associations',
  'Chambers of Commerce',
  'Universities & Think Tanks',
  'Business Alliances & Coalitions',
  'Industry Experts',
])

function normalizeStringList(values?: string[] | null) {
  return Array.from(new Set((values || []).map((value) => String(value || '').trim()).filter(Boolean)))
}

function pickAvailableTarget(targetOptions: readonly string[], candidates: readonly string[]) {
  for (const candidate of candidates) {
    if (targetOptions.includes(candidate)) return candidate
  }
  return candidates[0] || targetOptions[0] || ''
}

export function withVirtualTargetOptions(targetOptions: readonly string[]) {
  return normalizeStringList([...targetOptions])
    .filter((option) => option !== INSUFFICIENT_INFO_LABEL)
}

const RELATION_TYPE_ALIAS_MAP: Record<string, string> = {
  'Government': 'Government Agencies',
  'Government Agency': 'Government Agencies',
  'Media': 'Media & KOLs',
  'Media/KOL': 'Media & KOLs',
  'Associations': 'Associations & Experts',
  'Association': 'Associations & Experts',
  'Experts': 'Associations & Experts',
  'Needs Manual Review': INSUFFICIENT_INFO_LABEL,
  'Unknown': INSUFFICIENT_INFO_LABEL,
  // Older wording of the same answer
  'Insufficient Info': INSUFFICIENT_INFO_LABEL,
}

export function normalizeRelationType(value?: string | null) {
  const normalized = (value || '').trim()
  if (!normalized) return null
  const candidate = RELATION_TYPE_ALIAS_MAP[normalized] || normalized
  return RELATION_TYPE_OPTIONS.includes(candidate as (typeof RELATION_TYPE_OPTIONS)[number]) ? candidate : null
}

function normalizeTarget(value: string | null | undefined, targetOptions: readonly string[]) {
  const normalized = (value || '').trim()
  if (!normalized) return null
  if (targetOptions.includes(normalized)) return normalized

  const aliasCandidates = TARGET_SYNONYM_CANDIDATES[normalized]
  if (aliasCandidates) {
    return pickAvailableTarget(targetOptions, aliasCandidates)
  }

  return null
}

function normalizeRelationCandidates(values?: string[] | null) {
  return normalizeStringList(values)
    .map((value) => normalizeRelationType(value))
    .filter((value): value is string => Boolean(value))
}

function normalizeTargetCandidates(values: string[] | null | undefined, targetOptions: readonly string[]) {
  return normalizeStringList(values)
    .map((value) => normalizeTarget(value, targetOptions))
    .filter((value): value is string => Boolean(value))
}

export function normalizeAdminLevel(value?: string | null) {
  const normalized = (value || '').trim()
  if (!normalized) return null
  const aliasMap: Record<string, string> = {
    National: 'Federal',
    'Federal': 'Federal',
    'State': 'State',
    'Statewide': 'State',
    'County': 'County',
    'City': 'City',
    Municipal: 'City',
    'Town & Local': 'Town & Local',
    Town: 'Town & Local',
    Local: 'Town & Local',
    Neighborhood: 'Town & Local',
  }
  const candidate = aliasMap[normalized] || normalized
  return ADMIN_LEVEL_OPTIONS.includes(candidate as (typeof ADMIN_LEVEL_OPTIONS)[number]) ? candidate : null
}

const TITLE_LEVEL_ALIAS_MAP: Record<string, string> = {
  'Head of Organization': 'Senior',
  'Executive': 'Senior',
  'Leadership': 'Senior',
  'Deputy Head': 'Senior',
  'Department Head': 'Mid-level',
  'Manager': 'Mid-level',
  'Middle Management': 'Mid-level',
  'Mid': 'Mid-level',
  'Staff': 'Junior',
  'Individual Contributor': 'Junior',
  'Entry-level': 'Junior',
}

export function normalizeTitleLevel(value?: string | null) {
  const normalized = (value || '').trim()
  if (!normalized) return null
  const candidate = TITLE_LEVEL_ALIAS_MAP[normalized] || normalized
  return TITLE_LEVEL_OPTIONS.includes(candidate as (typeof TITLE_LEVEL_OPTIONS)[number]) ? candidate : null
}

function getAllowedTargetsByRelationType(relationType: string, targetOptions: readonly string[]) {
  const allowedSet =
    relationType === 'Government Agencies' ? GOVERNMENT_TARGETS
      : relationType === 'Media & KOLs' ? MEDIA_TARGETS
        : relationType === 'Associations & Experts' ? ASSOCIATION_TARGETS
          : relationType === INSUFFICIENT_INFO_LABEL ? new Set<string>()
          : new Set<string>(['Other'])

  return targetOptions.filter((option) => option === 'Other' || allowedSet.has(option))
}

function pickFirstAllowedTarget(
  candidates: readonly string[],
  relationType: string,
  targetOptions: readonly string[],
) {
  const allowedTargets = new Set(getAllowedTargetsByRelationType(relationType, targetOptions))
  for (const candidate of candidates) {
    if (allowedTargets.has(candidate)) return candidate
  }
  return null
}

function resolveFinalTarget(
  relationType: string,
  ruleValue: string | null,
  ruleConfidence: number,
  aiCandidates: readonly string[],
  targetOptions: readonly string[],
  adminLevel?: string | null,
) {
  if (relationType === INSUFFICIENT_INFO_LABEL) {
    return { value: '', source: 'fallback' as const }
  }
  if (relationType === 'Other') {
    return { value: pickAvailableTarget(targetOptions, ['Other']), source: 'fallback' as const }
  }

  // Only a rule value other than "Other" counts as a specific rule opinion
  const ruleInsufficient = ruleValue === INSUFFICIENT_INFO_LABEL
  const specificRuleValue = ruleValue && ruleValue !== 'Other' && ruleValue !== INSUFFICIENT_INFO_LABEL ? ruleValue : null
  const legalSpecificRule =
    specificRuleValue && pickFirstAllowedTarget([specificRuleValue], relationType, targetOptions)
  const aiInsufficient = aiCandidates.includes(INSUFFICIENT_INFO_LABEL)

  // 1. High-confidence rule (≥0.6) with a specific value: use it; AI does not override
  if (legalSpecificRule && ruleConfidence >= 0.6) {
    return { value: legalSpecificRule, source: 'rules' as const }
  }

  // 2. A valid AI value other than "Other" beats a low-confidence rule
  const aiSpecificCandidates = aiCandidates.filter((c) => c !== 'Other')
  const legalAiSpecific = pickFirstAllowedTarget(aiSpecificCandidates, relationType, targetOptions)
  if (legalAiSpecific) {
    return { value: legalAiSpecific, source: 'ai' as const }
  }

  // 3. A specific but low-confidence rule value still beats the "Other" fallback
  if (legalSpecificRule) {
    return { value: legalSpecificRule, source: 'rules' as const }
  }

  // 4. Final fallback: combine media type with admin level instead of defaulting to "Other"
  return {
    value: fallbackTargetByRelationType(relationType, targetOptions, adminLevel),
    source: 'fallback' as const,
  }
}

function buildPrompt(
  input: AiClassifyRequest,
  ruleResult: ClassificationRuleResult,
  targetOptions: readonly string[],
) {
  const missing = listMissing(ruleResult)
  const ruleView = {
    stakeholderType: ruleResult.stakeholderType,
    targetCategoryList: ruleResult.targetCategoryList,
    adminLevel: ruleResult.adminLevel,
    titleLevel: ruleResult.titleLevel,
  }

  return buildClassificationPrompt({
    input,
    targetOptions,
    missingFields: missing,
    ruleView,
  })
}

function sanitizeAiClassification(
  parsed: ParsedAiClassification,
  targetOptions: readonly string[],
  model: string | null,
  rawResponse: string,
): SanitizedAiClassification {
  return {
    orgNature: parsed.orgNature?.trim() || null,
    relationCandidates: normalizeRelationCandidates(parsed.relationCandidates),
    targetCandidates: normalizeTargetCandidates(parsed.targetCandidates, targetOptions),
    adminLevelHint: normalizeAdminLevel(parsed.adminLevelHint),
    titleLevelHint: normalizeTitleLevel(parsed.titleLevelHint),
    classificationStatus: parsed.classificationStatus === 'AI_INFO_ANOMALY' ? 'AI_INFO_ANOMALY' : 'SUCCESS',
    reason: parsed.reason || null,
    _model: model,
    _rawResponse: rawResponse,
  }
}

async function callClassificationAI(
  input: AiClassifyRequest,
  ruleResult: ClassificationRuleResult,
  targetOptions: readonly string[],
  opts: AnalyzeRecordClassificationOptions,
): Promise<SanitizedAiClassification | AiClientError> {
  const prompt = buildPrompt(input, ruleResult, targetOptions)
  const response = await requestAiJson<ParsedAiClassification>({
    prompt,
    model: opts.model,
    timeoutMs: opts.timeoutMs,
    scope: 'classification',
  })

  if (!response.ok) return response.error
  return sanitizeAiClassification(response.data, targetOptions, response.model, response.rawResponse)
}

function fallbackTargetByRelationType(
  relationType: string,
  targetOptions: readonly string[],
  adminLevel?: string | null,
) {
  if (relationType === 'Other') {
    return pickAvailableTarget(targetOptions, ['Other'])
  }
  if (relationType === INSUFFICIENT_INFO_LABEL) {
    return ''
  }
  if (relationType === 'Media & KOLs') {
    if (adminLevel === 'Federal') return pickAvailableTarget(targetOptions, ['National Media ≥3'])
    if (adminLevel === 'State') return pickAvailableTarget(targetOptions, ['State & Regional Media ≥3'])
    return pickAvailableTarget(targetOptions, ['Local Media ≥3'])
  }
  if (relationType === 'Associations & Experts') {
    return pickAvailableTarget(targetOptions, ['Industry Experts'])
  }
  // Government fallback: the broadest economic / general-purpose category
  return pickAvailableTarget(targetOptions, ['Economic Development Agencies'])
}

function mergeClassification(
  ruleResult: ClassificationRuleResult,
  aiResult: SanitizedAiClassification | AiClientError | null,
  targetOptions: readonly string[],
): { data: AiClassifyResult; sources: Record<keyof AiClassifyResult, AiSource> } {
  const aiOk = isSanitizedAiClassification(aiResult)

  const data: AiClassifyResult = {
    stakeholderType: '',
    targetCategoryList: '',
    adminLevel: '',
    titleLevel: '',
    region: '',
  }

  const sources: Record<keyof AiClassifyResult, AiSource> = {
    stakeholderType: 'none',
    targetCategoryList: 'none',
    adminLevel: 'none',
    titleLevel: 'none',
    region: 'none',
  }

  const aiRelationValue = aiOk ? (aiResult.relationCandidates[0] || null) : null
  const aiAdminLevelValue = aiOk ? aiResult.adminLevelHint : null
  const aiTitleValue = aiOk ? aiResult.titleLevelHint : null

  if (ruleResult.stakeholderType && ruleResult.confidence.stakeholderType >= 0.6) {
    data.stakeholderType = ruleResult.stakeholderType
    sources.stakeholderType = 'rules'
  } else if (!ruleResult.stakeholderType && aiRelationValue) {
    data.stakeholderType = aiRelationValue
    sources.stakeholderType = 'ai'
  } else if (ruleResult.stakeholderType && aiRelationValue && ruleResult.confidence.stakeholderType < 0.6) {
    data.stakeholderType = aiRelationValue
    sources.stakeholderType = 'ai'
  } else if (ruleResult.stakeholderType) {
    data.stakeholderType = ruleResult.stakeholderType
    sources.stakeholderType = 'rules'
  }

  if (!data.stakeholderType) {
    data.stakeholderType = INSUFFICIENT_INFO_LABEL
    sources.stakeholderType = 'fallback'
  }

  // Resolve adminLevel first for the targetCategoryList fallback (rules first, then the AI hint)
  const adminLevelHint = ruleResult.adminLevel || aiAdminLevelValue

  const targetResolution = resolveFinalTarget(
    data.stakeholderType,
    ruleResult.targetCategoryList,
    ruleResult.confidence.targetCategoryList,
    aiOk ? aiResult.targetCandidates : [],
    targetOptions,
    adminLevelHint,
  )
  data.targetCategoryList = targetResolution.value
  sources.targetCategoryList = targetResolution.source

  if (ruleResult.adminLevel && ruleResult.confidence.adminLevel >= 0.6) {
    data.adminLevel = ruleResult.adminLevel
    sources.adminLevel = 'rules'
  } else if (!ruleResult.adminLevel && aiAdminLevelValue) {
    data.adminLevel = aiAdminLevelValue
    sources.adminLevel = 'ai'
  } else if (ruleResult.adminLevel && aiAdminLevelValue && ruleResult.confidence.adminLevel < 0.6) {
    data.adminLevel = aiAdminLevelValue
    sources.adminLevel = 'ai'
  } else if (ruleResult.adminLevel) {
    data.adminLevel = ruleResult.adminLevel
    sources.adminLevel = 'rules'
  }

  if (!data.adminLevel) {
    data.adminLevel = 'County'
    sources.adminLevel = 'fallback'
  }

  if (ruleResult.titleLevel && ruleResult.confidence.titleLevel >= 0.6) {
    data.titleLevel = ruleResult.titleLevel
    sources.titleLevel = 'rules'
  } else if (!ruleResult.titleLevel && aiTitleValue) {
    data.titleLevel = aiTitleValue
    sources.titleLevel = 'ai'
  } else if (ruleResult.titleLevel && aiTitleValue && ruleResult.confidence.titleLevel < 0.6) {
    data.titleLevel = aiTitleValue
    sources.titleLevel = 'ai'
  } else if (ruleResult.titleLevel) {
    data.titleLevel = ruleResult.titleLevel
    sources.titleLevel = 'rules'
  }

  if (!data.titleLevel) {
    data.titleLevel = 'Junior'
    sources.titleLevel = 'fallback'
  }

  if (ruleResult.region) {
    data.region = ruleResult.region
    sources.region = ruleResult.confidence.region >= 1 ? 'session' : 'rules'
  } else {
    data.region = ''
    sources.region = 'fallback'
  }

  return { data, sources }
}

export async function analyzeRecordClassification(
  input: AiClassifyRequest,
  opts: AnalyzeRecordClassificationOptions = {},
): Promise<AiClassifyResponse> {
  const targetOptions = withVirtualTargetOptions(opts.targetOptions?.length ? opts.targetOptions : [...DEFAULT_TARGET_OPTIONS])
  const ruleInput: ClassificationRuleInput = {
    city: input.city || '',
    orgName: input.orgName || '',
    department: input.department || '',
    contactTitle: input.contactTitle || '',
    contactName: input.contactName || '',
    contactInfo: input.contactInfo || '',
    remark: input.remark || '',
  }

  const ruleResult = runClassificationRules(ruleInput, {
    role: opts.role,
    userRegion: opts.userRegion,
    targetOptions,
  })

  let aiResult: SanitizedAiClassification | AiClientError | null = null

  if (ruleResult.needAI && !opts.noAI) {
    try {
      aiResult = await callClassificationAI(input, ruleResult, targetOptions, opts)
    } catch (error) {
      aiResult = { _error: error instanceof Error ? error.message : String(error) }
    }
  }

  const { data, sources } = mergeClassification(ruleResult, aiResult, targetOptions)
  let usedModel: string | null = null
  if (isSanitizedAiClassification(aiResult)) {
    usedModel = aiResult._model ?? null
  }

  const warnings = [...ruleResult.warnings]
  let classificationStatus: 'SUCCESS' | 'AI_INFO_ANOMALY' | 'TECH_FAILED' = 'SUCCESS'
  let classificationWarning = ''
  let techFailedReason = ''
  let manualReviewReason = ''

  if (aiResult && '_error' in aiResult && aiResult._error) {
    classificationStatus = 'TECH_FAILED'
    techFailedReason = aiResult._error
    classificationWarning = `AI classification call failed: ${aiResult._error}`
    warnings.push(classificationWarning)
  }
  if (aiResult && '_parseError' in aiResult && aiResult._parseError) {
    classificationStatus = 'TECH_FAILED'
    techFailedReason = 'AI classification returned an invalid format; fell back to rule results'
    classificationWarning = techFailedReason
    warnings.push(classificationWarning)
  }
  if (isSanitizedAiClassification(aiResult) && aiResult.classificationStatus === 'AI_INFO_ANOMALY') {
    classificationStatus = 'AI_INFO_ANOMALY'
    classificationWarning = aiResult.reason || 'AI determined this is not a valid relationship'
  }
  if (ruleResult.note) {
    warnings.push(ruleResult.note)
  }
  const requiresManualReview = data.stakeholderType === INSUFFICIENT_INFO_LABEL || classificationStatus === 'TECH_FAILED'
  if (requiresManualReview) {
    manualReviewReason = 'Needs manual review: insufficient information or unclear classification'
    warnings.push(manualReviewReason)
  }

  return {
    success: true,
    data,
    meta: {
      needAI: ruleResult.needAI,
      usedModel,
      warnings,
      sources,
      requiresManualReview,
      classificationStatus,
      classificationWarning: classificationWarning || undefined,
      manualReviewReason: manualReviewReason || undefined,
      techFailedReason: techFailedReason || undefined,
    },
  }
}
