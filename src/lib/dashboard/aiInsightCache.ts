import type { AiInsightResponse, RegionDashboardAiInput } from '@/lib/ai/types'

interface AiInsightCacheEntry {
  data: AiInsightResponse['data']
  meta: AiInsightResponse['meta']
}

export function getAiInsightCacheKey(scope: string) {
  return `interorbit:ai-insight:${scope}`
}

export function getAiInsightContextCacheKey(scope: string, input: RegionDashboardAiInput) {
  const core = input.core || {
    totalRelations: 0,
    targetCoverage: 0,
    visitCoverage: 0,
    updateCoverage: 0,
    targetVisitCoverage: 0,
    targetUpdateCoverage: 0,
  }
  const quality = input.dataQuality
  const signature = [
    scope,
    input.regionName,
    input.periodLabel,
    core.totalRelations,
    Math.round((core.targetCoverage || 0) * 1000),
    Math.round((core.visitCoverage || 0) * 1000),
    Math.round((core.updateCoverage || 0) * 1000),
    Math.round((core.targetVisitCoverage || 0) * 1000),
    Math.round((core.targetUpdateCoverage || 0) * 1000),
    quality?.totalRecords ?? '',
    quality?.completeRecords ?? '',
    Math.round((quality?.completeRate ?? 0) * 1000),
    input.targetList.length,
    input.subMAs.length,
  ].join(':')

  return getAiInsightCacheKey(signature)
}

export function readAiInsightCache(key: string): AiInsightCacheEntry | null {
  if (typeof window === 'undefined') return null

  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null

    const parsed = JSON.parse(raw) as Partial<AiInsightCacheEntry> | null
    if (!parsed?.data || !parsed?.meta) return null

    return {
      data: parsed.data,
      meta: parsed.meta,
    }
  } catch {
    return null
  }
}

export function writeAiInsightCache(
  key: string,
  payload: Pick<AiInsightResponse, 'data' | 'meta'>,
) {
  if (typeof window === 'undefined') return

  try {
    window.localStorage.setItem(key, JSON.stringify(payload))
  } catch {}
}
