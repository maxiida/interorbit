import type { RegionDashboardAiInput } from '@/lib/ai/types'
import { normalizeRegionName, REGION_OPTIONS, HQ_REGION, isHqRegion } from '@/lib/constants'
import prisma from '@/lib/prisma'
import type {
  HQDashboardData,
  HQMetricsWindow,
  HQRegionComparisonStat,
  HQSummaryMetrics,
  HQTargetCoverageItem,
} from './hqDashboardTypes'
import {
  HQ_REGION_DEMO_BLUEPRINTS,
  HQ_REGION_DEMO_TARGET_NAMES,
} from './hqRegionDemoData'
import {
  buildCountItems,
  buildQualityStats,
  calculateMaintenanceRate,
  normalizeRawValue,
  normalizeText,
} from './utils'
import { buildTargetPanelData, isInsufficientTargetName, isOtherTargetName } from './targetPanelConfig'
import { countByState, summarizeCityStateCoverage } from '@/lib/geo/coverage'
import type { RegionAnnouncementItem } from './regionDashboardTypes'
import {
  DATA_START_QUARTER,
  DATA_START_YEAR,
  getLocalQuarterLabel,
  getLocalQuarterParts,
  getLocalQuarterRange,
  getLocalQuarterRangeByParts,
  getDataStartDate,
  nowLocal,
  parseLocalDate,
} from '@/lib/appTime'

const UNKNOWN_REGION_NAME = 'Unassigned'

interface HQRecord {
  id: number
  region: string
  city: string
  stakeholderType: string
  adminLevel: string
  targetCategoryList: string
  contactTitle: string
  latestInteractionDate: string | null
  visitDates: Date[]
  lastConfirmedAt: Date
  createdAt: Date
}

interface SummaryMetricsInternal extends HQSummaryMetrics {
  visitRate: number
  targetVisitRate: number
}

interface RegionSummaryInternal extends HQRegionComparisonStat {
  visitRate: number
  targetVisitRate: number
}

interface RawAnnouncementRow {
  id: number | bigint
  title: string
  content: string
  priority: string
  status: string
  scheduledAt: string | Date | null
  createdAt: string | Date
  expiresAt: string | Date | null
}

function parsePinnedAnnouncementTitle(rawTitle: string) {
  const title = normalizeText(rawTitle)
  const isPinned = title.startsWith('[Pinned]')
  return {
    isPinned,
    title: isPinned ? title.replace(/^(\[Pinned\])\s*/, '') : title,
  }
}

const DEMO_TARGET_CATEGORY_TOTAL = 8
const DEMO_CITY_WEIGHTS = [0.28, 0.21, 0.17, 0.14, 0.11, 0.09]
const DEMO_QUALITY_LEVEL_PATTERNS: Array<[number, number, number]> = [
  [0.18, 0.44, 0.38],
  [0.16, 0.47, 0.37],
  [0.21, 0.41, 0.38],
  [0.19, 0.42, 0.39],
]
const DEMO_QUALITY_REGION_PATTERNS: Array<[number, number, number, number, number, number]> = [
  [0.04, 0.18, 0.39, 0.22, 0.10, 0.07],
  [0.03, 0.16, 0.41, 0.24, 0.10, 0.06],
  [0.05, 0.20, 0.36, 0.21, 0.11, 0.07],
  [0.04, 0.17, 0.38, 0.23, 0.11, 0.07],
]
const DEMO_QUALITY_TYPE_PATTERNS: Array<[number, number, number, number]> = [
  [0.46, 0.27, 0.22, 0.05],
  [0.43, 0.30, 0.22, 0.05],
  [0.50, 0.23, 0.22, 0.05],
  [0.45, 0.25, 0.25, 0.05],
]

function getQuarterLabel(date = nowLocal()) {
  return getLocalQuarterLabel(date)
}

function getQuarterRange(date = nowLocal()) {
  return getLocalQuarterRange(date)
}

function getQuarterRangeByParts(year: number, quarter: number) {
  return getLocalQuarterRangeByParts(year, quarter)
}

function clampRangeEnd(end: Date, now: Date) {
  return end.getTime() > now.getTime() ? now : end
}

function calculateRelativeChange(current: number, previous: number) {
  if (previous <= 0) return current > 0 ? 1 : 0
  return (current - previous) / previous
}

function calculateRateDelta(current: number, previous: number) {
  return current - previous
}

function isDateWithinRange(value: string | Date | null | undefined, start: Date, end: Date) {
  if (!value) return false
  const date = parseLocalDate(value)
  if (!date) return false
  return date >= start && date < end
}

function isTrackableTargetCategory(value?: string | null) {
  const text = normalizeText(value)
  return !!text && !isOtherTargetName(text) && !isInsufficientTargetName(text)
}

function parseVisitDate(value: string | Date | null | undefined) {
  if (!value) return null
  return parseLocalDate(value)
}

function hasVisitWithinRange(record: Pick<HQRecord, 'visitDates'>, start: Date, end: Date) {
  return record.visitDates.some(date => date >= start && date < end)
}

function buildTargetCoverageList(
  records: HQRecord[],
  activeTargetNames: Set<string>,
): HQTargetCoverageItem[] {
  const targetCounts = new Map<string, number>()

  records.forEach((record) => {
    const key = normalizeText(record.targetCategoryList)
    if (!key) return
    targetCounts.set(key, (targetCounts.get(key) || 0) + 1)
  })

  const targetNames = new Set<string>([
    ...Array.from(activeTargetNames),
    ...Array.from(targetCounts.keys()),
  ])

  return Array.from(targetNames)
    .sort((left, right) => {
      const countDelta = (targetCounts.get(right) || 0) - (targetCounts.get(left) || 0)
      if (countDelta !== 0) return countDelta
      return left.localeCompare(right, 'en-US')
    })
    .map((name) => {
      const count = targetCounts.get(name) || 0
      return {
        name,
        count,
        ratio: records.length ? count / records.length : 0,
      }
    })
}

function buildMetricsWindow(
  records: HQRecord[],
  activeTargetNames: Set<string>,
  start: Date,
  end: Date,
  identity: Pick<HQMetricsWindow, 'key' | 'label' | 'year'> & Partial<Pick<HQMetricsWindow, 'quarter'>>,
): HQMetricsWindow {
  const eligibleRecords = records.filter(record => record.createdAt < end)
  const targetRecords = eligibleRecords.filter(record => isTrackableTargetCategory(record.targetCategoryList))
  const visitedRecords = eligibleRecords.filter(record => hasVisitWithinRange(record, start, end))
  const updatedRecords = eligibleRecords.filter(record => isDateWithinRange(record.lastConfirmedAt, start, end))
  const targetVisitedRecords = targetRecords.filter(record => hasVisitWithinRange(record, start, end))
  const targetUpdatedRecords = targetRecords.filter(record => isDateWithinRange(record.lastConfirmedAt, start, end))
  const targetPanel = buildTargetPanelData(buildCountItems(eligibleRecords.map(record => record.targetCategoryList)), eligibleRecords.length, activeTargetNames)

  return {
    ...identity,
    totalRecords: eligibleRecords.length,
    visitCoverageRate: calculateMaintenanceRate(eligibleRecords.length, visitedRecords.length),
    updateCoverageRate: calculateMaintenanceRate(eligibleRecords.length, updatedRecords.length),
    targetRelationshipCoverageRate: targetPanel.overallCoverageRate,
    targetVisitCoverageRate: calculateMaintenanceRate(targetRecords.length, targetVisitedRecords.length),
    targetUpdateCoverageRate: calculateMaintenanceRate(targetRecords.length, targetUpdatedRecords.length),
  }
}

function buildQuarterSeries(records: HQRecord[], activeTargetNames: Set<string>, now = nowLocal()) {
  const { year: currentYear, quarter: currentQuarter } = getLocalQuarterParts(now)
  const series: HQMetricsWindow[] = []

  for (let year = DATA_START_YEAR; year <= currentYear; year += 1) {
    const quarterStart = year === DATA_START_YEAR ? DATA_START_QUARTER : 1
    const quarterEnd = year === currentYear ? currentQuarter : 4

    for (let quarter = quarterStart; quarter <= quarterEnd; quarter += 1) {
      const range = getQuarterRangeByParts(year, quarter)
      const effectiveEnd = clampRangeEnd(range.end, now)
      if (effectiveEnd <= range.start) continue

      series.push(buildMetricsWindow(records, activeTargetNames, range.start, effectiveEnd, {
        key: `${year}-Q${quarter}`,
        label: `${year} Q${quarter}`,
        year,
        quarter: quarter as 1 | 2 | 3 | 4,
      }))
    }
  }

  return series
}

function buildSummaryMetrics(
  records: HQRecord[],
  activeTargetNames: Set<string>,
  currentQuarterRange: { start: Date; end: Date },
): SummaryMetricsInternal {
  const targetRecords = records.filter(record => isTrackableTargetCategory(record.targetCategoryList))
  const updatedCount = records.filter(record => isDateWithinRange(record.lastConfirmedAt, currentQuarterRange.start, currentQuarterRange.end)).length
  const visitedCount = records.filter(record => hasVisitWithinRange(record, currentQuarterRange.start, currentQuarterRange.end)).length
  const targetUpdatedCount = targetRecords.filter(record => isDateWithinRange(record.lastConfirmedAt, currentQuarterRange.start, currentQuarterRange.end)).length
  const targetVisitedCount = targetRecords.filter(record => hasVisitWithinRange(record, currentQuarterRange.start, currentQuarterRange.end)).length
  const targetList = buildTargetCoverageList(records, activeTargetNames)
  const targetPanel = buildTargetPanelData(targetList, records.length, activeTargetNames)
  const qualityStats = buildQualityStats(records)

  return {
    totalRelations: records.length,
    totalTargetCategories: targetPanel.totalTargetCategories,
    coveredTargetCategories: targetPanel.metCount,
    targetCoverageRate: targetPanel.overallCoverageRate,
    maintenanceRate: calculateMaintenanceRate(records.length, visitedCount),
    updateRate: calculateMaintenanceRate(records.length, updatedCount),
    targetMaintenanceRate: calculateMaintenanceRate(targetRecords.length, targetVisitedCount),
    targetUpdateRate: calculateMaintenanceRate(targetRecords.length, targetUpdatedCount),
    qualityLevel: qualityStats.qualityLevel,
    qualityRegion: qualityStats.qualityRegion,
    qualityType: qualityStats.qualityType,
    targetList,
    targetPanel,
    visitRate: calculateMaintenanceRate(records.length, visitedCount),
    targetVisitRate: calculateMaintenanceRate(targetRecords.length, targetVisitedCount),
  }
}

function toPublicSummaryMetrics(summary: SummaryMetricsInternal): HQSummaryMetrics {
  const { visitRate: _visitRate, targetVisitRate: _targetVisitRate, ...rest } = summary
  return rest
}

function splitByShares(total: number, shares: number[]) {
  if (total <= 0) return shares.map(() => 0)

  const raw = shares.map((share) => total * share)
  const base = raw.map((value) => Math.floor(value))
  let remaining = total - base.reduce((sum, value) => sum + value, 0)

  const remainders = raw
    .map((value, index) => ({ index, decimal: value - Math.floor(value) }))
    .sort((left, right) => right.decimal - left.decimal)

  for (let i = 0; i < remainders.length && remaining > 0; i += 1) {
    base[remainders[i].index] += 1
    remaining -= 1
  }

  return base
}

function buildDemoTargetCoverageList(
  totalRelations: number,
  targetNames: string[],
  seedIndex: number,
): HQTargetCoverageItem[] {
  return targetNames.slice(0, 8).map((name, index) => {
    const share = 0.14 - index * 0.013
    const factor = 0.88 + ((seedIndex + index) % 4) * 0.06
    const count = Math.max(8, Math.round(totalRelations * share * factor))

    return {
      name,
      count,
      ratio: totalRelations > 0 ? count / totalRelations : 0,
    }
  })
}

function buildDemoTopCities(cityNames: string[], totalRelations: number) {
  const totalCityRelations = Math.round(totalRelations * 0.64)
  const counts = splitByShares(totalCityRelations, DEMO_CITY_WEIGHTS)

  return cityNames.map((name, index) => ({
    name,
    count: counts[index] || 0,
  }))
}

function buildDemoRegionSummary(
  seedIndex: number,
  activeTargetNames: Set<string>,
): RegionSummaryInternal {
  const blueprint = HQ_REGION_DEMO_BLUEPRINTS[seedIndex]
  const targetNames = Array.from(activeTargetNames)
  const effectiveTargetNames = targetNames.length ? targetNames : [...HQ_REGION_DEMO_TARGET_NAMES]
  const totalTargetCategories = Math.max(DEMO_TARGET_CATEGORY_TOTAL, effectiveTargetNames.length)
  const coveredTargetCategories = Math.round(blueprint.targetCoverageRate * totalTargetCategories)
  const levelPattern = DEMO_QUALITY_LEVEL_PATTERNS[seedIndex % DEMO_QUALITY_LEVEL_PATTERNS.length]
  const regionPattern = DEMO_QUALITY_REGION_PATTERNS[seedIndex % DEMO_QUALITY_REGION_PATTERNS.length]
  const typePattern = DEMO_QUALITY_TYPE_PATTERNS[seedIndex % DEMO_QUALITY_TYPE_PATTERNS.length]
  const [senior, mid, junior] = splitByShares(blueprint.totalRelations, [...levelPattern])
  const [central, province, city, county, town, belowTown] = splitByShares(blueprint.totalRelations, [...regionPattern])
  const [admin, media, assoc, other] = splitByShares(blueprint.totalRelations, [...typePattern])
  const visitRate = Math.min(0.92, blueprint.maintenanceRate - 0.05 + (seedIndex % 4) * 0.02)
  const targetVisitRate = Math.min(0.95, blueprint.targetMaintenanceRate - 0.03 + (seedIndex % 3) * 0.015)

  return {
    name: blueprint.name,
    totalRelations: blueprint.totalRelations,
    totalTargetCategories,
    coveredTargetCategories,
    targetCoverageRate: blueprint.targetCoverageRate,
    maintenanceRate: blueprint.maintenanceRate,
    updateRate: blueprint.updateRate,
    targetMaintenanceRate: blueprint.targetMaintenanceRate,
    targetUpdateRate: blueprint.targetUpdateRate,
    qualityLevel: { senior, mid, junior },
    qualityRegion: { central, province, city, county, town, belowTown },
    qualityType: { admin, media, assoc, other },
    targetList: buildDemoTargetCoverageList(blueprint.totalRelations, effectiveTargetNames, seedIndex),
    topCities: buildDemoTopCities(blueprint.topCities, blueprint.totalRelations),
    quarterSeries: [],
    visitRate,
    targetVisitRate,
  }
}

function buildDemoRegionSummaries(activeTargetNames: Set<string>) {
  return HQ_REGION_DEMO_BLUEPRINTS.map((_, index) => buildDemoRegionSummary(index, activeTargetNames))
}

function buildAiContext(params: {
  currentMetrics: HQMetricsWindow
  previousMetrics?: HQMetricsWindow
  summary: SummaryMetricsInternal
  regions: RegionSummaryInternal[]
  regionName?: string
}): RegionDashboardAiInput {
  const { currentMetrics, previousMetrics, summary, regions, regionName = 'HQ' } = params

  return {
    regionName,
    periodLabel: currentMetrics.label,
    core: {
      totalRelations: currentMetrics.totalRecords,
      targetCoverage: currentMetrics.targetRelationshipCoverageRate,
      visitCoverage: currentMetrics.visitCoverageRate,
      updateCoverage: currentMetrics.updateCoverageRate,
      targetVisitCoverage: currentMetrics.targetVisitCoverageRate,
      targetUpdateCoverage: currentMetrics.targetUpdateCoverageRate,
    },
    delta: {
      totalRelations: previousMetrics
        ? calculateRelativeChange(currentMetrics.totalRecords, previousMetrics.totalRecords)
        : 0,
      targetCoverage: previousMetrics
        ? calculateRateDelta(currentMetrics.targetRelationshipCoverageRate, previousMetrics.targetRelationshipCoverageRate)
        : 0,
      visitCoverage: previousMetrics
        ? calculateRateDelta(currentMetrics.visitCoverageRate, previousMetrics.visitCoverageRate)
        : 0,
      updateCoverage: previousMetrics
        ? calculateRateDelta(currentMetrics.updateCoverageRate, previousMetrics.updateCoverageRate)
        : 0,
      targetVisitCoverage: previousMetrics
        ? calculateRateDelta(currentMetrics.targetVisitCoverageRate, previousMetrics.targetVisitCoverageRate)
        : 0,
      targetUpdateCoverage: previousMetrics
        ? calculateRateDelta(currentMetrics.targetUpdateCoverageRate, previousMetrics.targetUpdateCoverageRate)
        : 0,
    },
    titleDistribution: {
      high: summary.qualityLevel.senior,
      mid: summary.qualityLevel.mid,
      low: summary.qualityLevel.junior,
    },
    adminDistribution: {
      provincePlus: summary.qualityRegion.central + summary.qualityRegion.province,
      city: summary.qualityRegion.city,
      district: summary.qualityRegion.county,
      town: summary.qualityRegion.town + summary.qualityRegion.belowTown,
    },
    relationTypeDistribution: {
      government: summary.qualityType.admin,
      media: summary.qualityType.media,
      association: summary.qualityType.assoc,
    },
    targetList: summary.targetList.map(item => ({
      name: item.name,
      count: item.count,
      ratio: item.ratio,
    })),
    subMAs: regions.map(item => ({
      name: item.name,
      coverage: item.targetCoverageRate,
      visit: item.visitRate,
      update: item.updateRate,
      total: item.totalRelations,
    })),
  }
}

async function loadHQAnnouncements(): Promise<RegionAnnouncementItem[]> {
  try {
    const now = nowLocal()
    const rows = normalizeRawValue(
      await prisma.$queryRawUnsafe<RawAnnouncementRow[]>(
        `SELECT id, title, content, priority, status, scheduledAt, createdAt, expiresAt
           FROM announcements
          WHERE isActive = 1
            AND status IN ('published', 'scheduled')
            AND (expiresAt IS NULL OR expiresAt >= ?)
            AND (status = 'published' OR (status = 'scheduled' AND scheduledAt <= ?))
          ORDER BY createdAt DESC
          LIMIT 30`,
        now,
        now,
      ),
    )

    return rows
      .map((row) => {
        const parsed = parsePinnedAnnouncementTitle(row.title)
        const priority: RegionAnnouncementItem['priority'] =
          row.priority === 'urgent' || row.priority === 'high' ? row.priority : 'normal'
        const status: RegionAnnouncementItem['status'] =
          row.status === 'scheduled' || row.status === 'draft' ? row.status : 'published'

        return {
          id: Number(row.id),
          title: parsed.title || 'Untitled announcement',
          content: normalizeText(row.content),
          priority,
          isPinned: parsed.isPinned,
          status,
          scheduledAt: parseLocalDate(row.scheduledAt)?.toISOString() || null,
          createdAt: parseLocalDate(row.createdAt)?.toISOString() || '',
          expiresAt: parseLocalDate(row.expiresAt)?.toISOString() || null,
        }
      })
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1
        return (parseLocalDate(b.createdAt)?.getTime() || 0) - (parseLocalDate(a.createdAt)?.getTime() || 0)
      })
      .slice(0, 8)
  } catch {
    return []
  }
}

export async function buildHQDashboardData(region?: string): Promise<HQDashboardData> {
  const [records, activeTargetCategories, announcements, employeeAnomalyCount, infoAnomalyCount] = await Promise.all([
    prisma.prmRecord.findMany({
      where: { isDeleted: false, relationStatus: { in: ['NORMAL', 'Normal'] }, ...(region ? { region } : {}) },
      select: {
        id: true,
        region: true,
        city: true,
        stakeholderType: true,
        adminLevel: true,
        targetCategory: { select: { name: true } },
        contactTitle: true,
        latestInteractionDate: true,
        interactions: {
          where: { isDeleted: false },
          select: { date: true, dateDt: true },
        },
        lastConfirmedAt: true,
        createdAt: true,
      },
      orderBy: { lastConfirmedAt: 'desc' },
    }),
    prisma.targetCategory.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: { name: true },
    }),
    loadHQAnnouncements(),
    prisma.prmRecord.count({ where: { isDeleted: false, relationStatus: { in: ['EMPLOYEE_ANOMALY', 'Owner Inactive', 'Owner Inactive'] }, ...(region ? { region } : {}) } }),
    prisma.prmRecord.count({ where: { isDeleted: false, relationStatus: { in: ['INFO_ANOMALY', 'Incomplete Info'] }, ...(region ? { region } : {}) } }),
  ])

  const activeTargetNames = new Set(
    activeTargetCategories
      .map(item => normalizeText(item.name))
      .filter(isTrackableTargetCategory),
  )

  const normalizedRecords: HQRecord[] = records.map(r => ({
    ...r,
    targetCategoryList: isInsufficientTargetName((r as any).targetCategory?.name) ? '' : ((r as any).targetCategory?.name || ''),
    visitDates: ((r as any).interactions || [])
      .map((item: { date?: string | null; dateDt?: Date | null }) => parseVisitDate(item.dateDt || item.date))
      .filter((date: Date | null): date is Date => !!date),
  }))

  const dataStart = getDataStartDate()
  const validRecords = normalizedRecords.filter(r => r.createdAt >= dataStart)

  const nowDate = nowLocal()
  const currentQuarterRange = getQuarterRange(nowDate)
  const groupedByRegion = new Map<string, HQRecord[]>()

  validRecords.forEach((record) => {
    const regionName = normalizeRegionName(normalizeText(record.region)) || UNKNOWN_REGION_NAME
    const list = groupedByRegion.get(regionName)
    if (list) {
      list.push(record)
    } else {
      groupedByRegion.set(regionName, [record])
    }
  })

  // Region comparisons exclude HQ: HQ is not a region, so ranking it in the same table as the regions makes no sense,
  // and it would leave the gap in "regions' sum ≠ company total" unexplained. HQ relationships are shown separately on the HQ relationships page.
  const regionOrder = [
    ...REGION_OPTIONS,
    ...Array.from(groupedByRegion.keys()).filter(name => !REGION_OPTIONS.includes(name)),
  ].filter(name => !isHqRegion(name))

  const regionSummariesInternal: RegionSummaryInternal[] = regionOrder.map((name) => {
    const regionRecords = groupedByRegion.get(name) || []
    const summary = buildSummaryMetrics(regionRecords, activeTargetNames, currentQuarterRange)

    return {
      name,
      topCities: buildCountItems(regionRecords.map(record => record.city), 6),
      quarterSeries: buildQuarterSeries(regionRecords, activeTargetNames, nowDate),
      cityCount: summarizeCityStateCoverage(regionRecords.map(record => record.city)).cities.length,
      stateCounts: countByState(regionRecords),
      ...summary,
    }
  })
  const effectiveRegionSummariesInternal = regionSummariesInternal

  // HQ relationship scope: only relationships whose region is HQ (overview is still the company-wide total including HQ)
  const hqRecords = groupedByRegion.get(HQ_REGION) || []

  const overviewSummary = buildSummaryMetrics(validRecords, activeTargetNames, currentQuarterRange)
  const hqSummary = buildSummaryMetrics(hqRecords, activeTargetNames, currentQuarterRange)
  const overviewQuarterSeries = buildQuarterSeries(validRecords, activeTargetNames, nowDate)
  const hqQuarterSeries = buildQuarterSeries(hqRecords, activeTargetNames, nowDate)
  const currentMetrics = overviewQuarterSeries[overviewQuarterSeries.length - 1] || buildMetricsWindow(
    validRecords,
    activeTargetNames,
    currentQuarterRange.start,
    clampRangeEnd(currentQuarterRange.end, nowDate),
    {
      key: `${getLocalQuarterParts(nowDate).year}-Q${getLocalQuarterParts(nowDate).quarter}`,
      label: getQuarterLabel(nowDate),
      year: getLocalQuarterParts(nowDate).year,
      quarter: getLocalQuarterParts(nowDate).quarter as 1 | 2 | 3 | 4,
    },
  )
  const previousMetrics = overviewQuarterSeries.length > 1 ? overviewQuarterSeries[overviewQuarterSeries.length - 2] : undefined

  const coverage = summarizeCityStateCoverage(validRecords.map((record) => record.city))
  const regionWithData = new Set(
    Array.from(groupedByRegion.keys()).filter(
      (name) => name !== 'HQ' && name !== UNKNOWN_REGION_NAME && (groupedByRegion.get(name)?.length || 0) > 0,
    ),
  )
  const earlierRecords = validRecords.filter((record) => record.createdAt < currentQuarterRange.start)
  const earlierCoverage = summarizeCityStateCoverage(earlierRecords.map((record) => record.city))
  const geoCoverage = {
    previous: {
      stateCount: earlierCoverage.states.length,
      cityCount: earlierCoverage.cities.length,
      totalRelations: earlierRecords.length,
    },
    regionCount: regionWithData.size,
    stateCount: coverage.states.length,
    cityCount: coverage.cities.length,
    totalRelations: validRecords.length,
  }

  return {
    currentQuarterLabel: getQuarterLabel(nowDate),
    lastUpdatedAt: validRecords[0]?.lastConfirmedAt?.toISOString() || null,
    overview: {
      ...toPublicSummaryMetrics(overviewSummary),
      aiContext: buildAiContext({
        currentMetrics,
        previousMetrics,
        summary: overviewSummary,
        regions: region ? [] : effectiveRegionSummariesInternal,
        regionName: region || 'HQ',
      }),
    },
    hqRelations: toPublicSummaryMetrics(hqSummary),
    regions: effectiveRegionSummariesInternal.map(({ visitRate: _visitRate, targetVisitRate: _targetVisitRate, ...rest }) => rest),
    geoCoverage,
    announcements,
    anomalyCounts: { employee: employeeAnomalyCount, info: infoAnomalyCount },
    metadata: {
      totalRegions: effectiveRegionSummariesInternal.length,
      totalActiveTargets: activeTargetNames.size,
    },
    maintenance: {
      overview: {
        quarterSeries: overviewQuarterSeries,
      },
      hqRelations: {
        quarterSeries: hqQuarterSeries,
      },
    },
  }
}
