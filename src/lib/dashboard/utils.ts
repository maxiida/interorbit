import type { QualityLevel, QualityRegion, QualityType } from '@/lib/mock/dashboardData'
import { nowLocal } from '@/lib/appTime'
import { TARGET_PANEL_CONFIG } from './targetPanelConfig'
import { SEGMENT_GROUPS, segmentGroupOf } from '@/lib/segments'

export const RECENT_WINDOW_DAYS = 90
export const RECENT_WINDOW_MS = RECENT_WINDOW_DAYS * 24 * 60 * 60 * 1000

export const TYPE_META = SEGMENT_GROUPS

export interface QualitySourceRecord {
  stakeholderType: string
  adminLevel: string
  contactTitle?: string
  targetCategoryList?: string
}

export interface CountItem {
  name: string
  count: number
}

export function normalizeRawValue<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_, currentValue) =>
      typeof currentValue === 'bigint' ? Number(currentValue) : currentValue,
    ),
  ) as T
}

export function normalizeText(value?: string | null) {
  return (value || '').trim()
}

export function isMeaningfulText(value?: string | null) {
  return normalizeText(value).length >= 2
}

export function isMaintainedWithinWindow(lastConfirmedAt: Date, now = nowLocal().getTime()) {
  return lastConfirmedAt.getTime() >= now - RECENT_WINDOW_MS
}

export function calculateMaintenanceRate(total: number, maintained: number) {
  if (total <= 0) return 0
  return maintained / total
}

export function getTypeBucket(typeName: string): keyof typeof TYPE_META {
  const normalized = normalizeText(typeName)
  if (!normalized) return 'other'
  if (normalized === 'Other') return 'other'
  if (/media|kol|creator/i.test(normalized)) return 'media'
  if (/association|expert|society|chamber/i.test(normalized)) return 'assoc'
  if (/government|agenc|regulator|authorit|department|court|enforcement|public|community/i.test(normalized)) return 'admin'
  return 'other'
}

export function getRegionBucket(levelName: string): keyof QualityRegion {
  const normalized = normalizeText(levelName)
  if (normalized === 'Federal') return 'central'
  if (normalized === 'State') return 'province'
  if (normalized === 'County') return 'city'
  if (normalized === 'City') return 'county'
  if (normalized === 'Town & Local') return 'town'
  return 'city'
}

export function getDecisionBucket(record: Pick<QualitySourceRecord, 'contactTitle' | 'adminLevel'>): keyof QualityLevel {
  const title = normalizeText(record.contactTitle)

  if (/\b(deputy|vice|assistant|associate)\b/i.test(title)) return 'mid'
  if (/\b(director|commissioner|secretary|president|chair(man|woman|person)?|chief|mayor|publisher|editor-in-chief|ceo)\b/i.test(title)) return 'senior'
  if (/\b(manager|head|lead|supervisor|editor|officer|coordinator)\b/i.test(title)) return 'mid'

  const level = normalizeText(record.adminLevel)
  if (level === 'Federal' || level === 'State') return 'senior'
  if (level === 'County') return 'mid'
  return 'junior'
}

export function buildQualityStats(records: QualitySourceRecord[]) {
  const qualityLevel: QualityLevel = { senior: 0, mid: 0, junior: 0 }
  const qualityRegion: QualityRegion = { central: 0, province: 0, city: 0, county: 0, town: 0, belowTown: 0 }
  const qualityType: QualityType = { admin: 0, media: 0, assoc: 0, other: 0 }

  records.forEach((record) => {
    qualityLevel[getDecisionBucket(record)] += 1
    qualityRegion[getRegionBucket(record.adminLevel)] += 1
    qualityType[record.targetCategoryList ? segmentGroupOf(record.targetCategoryList) : getTypeBucket(record.stakeholderType)] += 1
  })

  return { qualityLevel, qualityRegion, qualityType }
}

export function sortCountItems(map: Map<string, number>, limit?: number): CountItem[] {
  const items = Array.from(map.entries())
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1]
      return a[0].localeCompare(b[0], 'en-US')
    })
    .map(([name, count]) => ({ name, count }))

  return typeof limit === 'number' ? items.slice(0, limit) : items
}

export function buildCountItems(values: Array<string | null | undefined>, limit?: number): CountItem[] {
  const map = new Map<string, number>()

  values.forEach((value) => {
    const key = normalizeText(value)
    if (!key) return
    map.set(key, (map.get(key) || 0) + 1)
  })

  return sortCountItems(map, limit)
}

export const HQ_TARGET_PANEL_ITEMS: Array<{ name: string; aliases: string[] }> = TARGET_PANEL_CONFIG
  .filter(item => item.group === 'admin')
  .map(({ name, aliases }) => ({ name, aliases }))

export function buildTargetPanelItems(targetList: Array<{ name: string; count: number; ratio: number }>) {
  const countMap = new Map(targetList.map(item => [item.name, item]))
  const matchedNames = new Set<string>()

  const baseItems = HQ_TARGET_PANEL_ITEMS.map((item) => {
    const matched = item.aliases
      .map(alias => countMap.get(alias))
      .find(Boolean)
    if (matched) matchedNames.add(matched.name)

    return {
      name: item.name,
      count: matched?.count || 0,
      ratio: matched?.ratio || 0,
    }
  })

  const customItems = targetList
    .filter(item => !matchedNames.has(item.name))
    .map(item => ({
      name: item.name,
      count: item.count,
      ratio: item.ratio,
    }))

  return [...baseItems, ...customItems]
}
