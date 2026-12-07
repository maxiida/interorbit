// Target list coverage view: enabled core items + Other
// Editing this list changes both the HQ dashboard and the region dashboard

import { SEGMENTS, segmentGroupOf, storedNamesFor, toSegment } from '@/lib/segments'

export type TargetGroup = 'admin' | 'media' | 'assoc' | 'other'

export interface TargetPanelItemConfig {
  name: string
  group: TargetGroup
  threshold: number // regular=1, media=2 or 3, Other=0 (not counted toward coverage)
  aliases: string[]
  tooltip?: string
}

export const TARGET_PANEL_CONFIG: TargetPanelItemConfig[] = SEGMENTS.map((s) => ({
  name: s.name,
  group: s.group,
  threshold: s.threshold,
  aliases: storedNamesFor(s.name),
  tooltip: s.tooltip,
}))

export const CORE_TARGET_TOTAL = TARGET_PANEL_CONFIG.length

export const TARGET_COVERAGE_TOOLTIP =
  'Target coverage = target items that meet their threshold / enabled target items other than "Other". A regular category meets its threshold with 1 relationship; media categories use their configured threshold. "Other" only shows its share of relationships and does not count toward coverage.'

export interface TargetPanelCoreItem {
  name: string
  group: Exclude<TargetGroup, 'other'>
  threshold: number
  count: number
  ratio: number
  met: boolean
  tooltip?: string
}

export interface TargetPanelOtherItem {
  count: number
  ratio: number
}

export interface TargetPanelData {
  coreItems: TargetPanelCoreItem[]
  otherItem: TargetPanelOtherItem
  metCount: number
  totalTargetCategories: number
  overallCoverageRate: number
  totalRelations: number
}

function normalizeTargetName(name: string) {
  return name.trim()
}

export function isInsufficientTargetName(name?: string | null) {
  const normalized = normalizeTargetName(name || '')
  return normalized === 'Insufficient Info' || normalized === 'Not Enough Info'
}

export function isOtherTargetName(name?: string | null) {
  return normalizeTargetName(name || '').includes('Other')
}

function buildActiveConfig(activeTargetNames?: Iterable<string> | null): TargetPanelItemConfig[] {
  if (!activeTargetNames) return TARGET_PANEL_CONFIG

  const segments = Array.from(activeTargetNames)
    .map(name => toSegment(normalizeTargetName(name)))
    .filter(name => name && !isOtherTargetName(name) && !isInsufficientTargetName(name))

  return Array.from(new Set(segments)).map((name) =>
    TARGET_PANEL_CONFIG.find(config => config.name === name)
    || { name, group: segmentGroupOf(name), threshold: 1, aliases: [name] },
  )
}

/**
 * Takes the backend's {name,count}[](full list, including "Other" and any custom names) and the total relationship count,
 * and outputs the enabled core items + 1 "Other" rollup + target coverage.
 *
 * - Entries that match no core-item alias and whose name does not contain "Other": not shown and not counted.
 * - Several names hitting the same core item's aliases: counts are summed.
 * - Several names containing "Other": counts are summed into otherItem.
 */
export function buildTargetPanelData(
  targetList: Array<{ name: string; count: number }> | undefined | null,
  totalRelations: number,
  activeTargetNames?: Iterable<string> | null,
): TargetPanelData {
  const list = Array.isArray(targetList) ? targetList : []
  const countMap = new Map<string, number>()
  list.forEach((item) => {
    const key = normalizeTargetName(item?.name || '')
    if (!key) return
    countMap.set(key, (countMap.get(key) || 0) + (Number(item.count) || 0))
  })

  const consumed = new Set<string>()
  const activeConfig = buildActiveConfig(activeTargetNames)
  const coreItems: TargetPanelCoreItem[] = activeConfig.map((config) => {
    let count = 0
    for (const alias of config.aliases) {
      const c = countMap.get(alias)
      if (typeof c === 'number') {
        count += c
        consumed.add(alias)
      }
    }
    const met = count >= config.threshold
    const ratio = totalRelations > 0 ? count / totalRelations : 0
    return {
      name: config.name,
      group: config.group as Exclude<TargetGroup, 'other'>,
      threshold: config.threshold,
      count,
      ratio,
      met,
      tooltip: config.tooltip,
    }
  })

  let otherCount = 0
  countMap.forEach((count, name) => {
    if (consumed.has(name)) return
    if (isOtherTargetName(name)) otherCount += count
    // Other unmatched items: ignored
  })

  const otherItem: TargetPanelOtherItem = {
    count: otherCount,
    ratio: totalRelations > 0 ? otherCount / totalRelations : 0,
  }

  const metCount = coreItems.filter((item) => item.met).length
  const totalTargetCategories = coreItems.length
  return {
    coreItems,
    otherItem,
    metCount,
    totalTargetCategories,
    overallCoverageRate: totalTargetCategories > 0 ? metCount / totalTargetCategories : 0,
    totalRelations,
  }
}

/** UI label for a stored segment name. */
export function segmentLabel(name?: string | null) {
  const segment = toSegment(name)
  return segment === 'Insufficient Info' ? 'Not Enough Info' : segment
}
