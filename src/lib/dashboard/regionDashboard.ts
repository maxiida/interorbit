import { segmentGroupOf } from '@/lib/segments'
import prisma from '@/lib/prisma'
import { buildAnnouncementSqlWhere } from '@/lib/announcementVisibility'
import { buildMaintainerOrgDisplayFromStoredFields, isValidMaintainerOrgLabel } from '@/lib/orgDerivation'
import type { RegionDashboardAiInput } from '@/lib/ai/types'
import type {
  RegionAnnouncementItem,
  RegionCountItem,
  RegionDashboardData,
  RegionMaintenanceHistoryItem,
  RegionMetricsWindow,
  RegionOrganizationStat,
  RegionPendingApprovalItem,
} from './regionDashboardTypes'
import type { QualityLevel, QualityRegion, QualityType } from '@/lib/mock/dashboardData'
import { buildTargetPanelData, isInsufficientTargetName, isOtherTargetName } from './targetPanelConfig'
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

const RECENT_WINDOW_DAYS = 90
const RECENT_WINDOW_MS = RECENT_WINDOW_DAYS * 24 * 60 * 60 * 1000
const UNKNOWN_ORG_NAME = 'Unlabeled org'
const AI_MIN_REQUIRED_RECORDS = 5
const AI_MIN_COMPLETE_RATE = 0.7

const TYPE_META = {
  admin: { label: 'Government', color: '#60A5FA' },
  media: { label: 'Media', color: '#A78BFA' },
  assoc: { label: 'Industry & Community', color: '#818CF8' },
  other: { label: 'Other', color: '#94A3B8' },
} as const

interface DashboardRecord {
  id: number
  city: string
  stakeholderType: string
  adminLevel: string
  targetCategoryList: string
  maintainerOrg: string
  ownerOrgName: string
  contactTitle: string
  priority: string
  latestInteractionDate: string
  visitDates: Date[]
  lastConfirmedAt: Date
  createdAt: Date
}

interface RawAnnouncementRow {
  id: number | bigint
  title: string
  content: string
  priority: string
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

interface RawSnapshotRow {
  year: number | bigint
  quarter: number | bigint
  maintenanceRate: number
  targetCoverage: number
  totalRecords: number | bigint
  updatedRecords: number | bigint
  createdAt: string | Date
}

function normalizeRawValue<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_, currentValue) =>
      typeof currentValue === 'bigint' ? Number(currentValue) : currentValue,
    ),
  ) as T
}

function normalizeText(value?: string | null) {
  return (value || '').trim()
}

function isMeaningfulText(value?: string | null) {
  return normalizeText(value).length >= 2
}

function buildAiDataQuality(records: DashboardRecord[]) {
  const missing = {
    city: 0,
    targetCategory: 0,
    contactTitle: 0,
    maintainerOrg: 0,
    latestInteractionDate: 0,
    lastConfirmedAt: 0,
  }

  records.forEach((record) => {
    if (!isMeaningfulText(record.city)) missing.city += 1
    if (!isMeaningfulText(record.targetCategoryList)) missing.targetCategory += 1
    if (!isMeaningfulText(record.contactTitle)) missing.contactTitle += 1
    if (!isMeaningfulText(record.maintainerOrg)) missing.maintainerOrg += 1
    if (!record.latestInteractionDate || !parseLocalDate(record.latestInteractionDate)) {
      missing.latestInteractionDate += 1
    }
    if (!record.lastConfirmedAt || Number.isNaN(record.lastConfirmedAt.getTime())) {
      missing.lastConfirmedAt += 1
    }
  })

  const completeRecords = records.filter((record) =>
    isMeaningfulText(record.city)
    && isMeaningfulText(record.contactTitle)
    && isMeaningfulText(record.maintainerOrg)
    && !!record.lastConfirmedAt
    && !Number.isNaN(record.lastConfirmedAt.getTime()),
  ).length

  return {
    totalRecords: records.length,
    completeRecords,
    completeRate: records.length ? completeRecords / records.length : 0,
    minRequiredRecords: AI_MIN_REQUIRED_RECORDS,
    minCompleteRate: AI_MIN_COMPLETE_RATE,
    missing,
  }
}

function normalizeOrgName(value?: string | null) {
  const text = normalizeText(value)
  return text || UNKNOWN_ORG_NAME
}

function getQuarterLabel(date = nowLocal()) {
  return getLocalQuarterLabel(date)
}

function getQuarterRange(date = nowLocal()) {
  return getLocalQuarterRange(date)
}

function getQuarterRangeByParts(year: number, quarter: number) {
  return getLocalQuarterRangeByParts(year, quarter)
}

function getQuarterParts(date = nowLocal()) {
  return getLocalQuarterParts(date)
}

function clampRangeEnd(end: Date, now: Date) {
  return end.getTime() > now.getTime() ? now : end
}

function isTrackableTargetCategory(value?: string | null) {
  const text = normalizeText(value)
  return !!text && !isOtherTargetName(text) && !isInsufficientTargetName(text)
}

function isDateWithinRange(value: string | Date | null | undefined, start: Date, end: Date) {
  if (!value) return false
  const date = parseLocalDate(value)
  if (!date) return false
  return date >= start && date < end
}

function parseVisitDate(value: string | Date | null | undefined) {
  if (!value) return null
  return parseLocalDate(value)
}

function hasVisitWithinRange(record: Pick<DashboardRecord, 'visitDates'>, start: Date, end: Date) {
  return record.visitDates.some(date => date >= start && date < end)
}

function existedBeforeEnd(record: Pick<DashboardRecord, 'createdAt' | 'visitDates'>, end: Date) {
  return record.createdAt < end || record.visitDates.some(date => date < end)
}

function isMaintainedWithinWindow(lastConfirmedAt: Date, now = nowLocal().getTime()) {
  return lastConfirmedAt.getTime() >= now - RECENT_WINDOW_MS
}

function getTypeBucket(typeName: string): keyof typeof TYPE_META {
  const normalized = normalizeText(typeName)
  if (!normalized) return 'other'
  if (normalized === 'Other') return 'other'
  if (/media|kol|creator/i.test(normalized)) return 'media'
  if (/association|expert|society|chamber/i.test(normalized)) return 'assoc'
  if (/government|agenc|regulator|authorit|department|court|enforcement|public|community/i.test(normalized)) return 'admin'
  return 'other'
}

function getRegionBucket(levelName: string): keyof QualityRegion {
  const normalized = normalizeText(levelName)
  if (normalized === 'Federal') return 'central'
  if (normalized === 'State') return 'province'
  if (normalized === 'County') return 'city'
  if (normalized === 'City') return 'county'
  if (normalized === 'Town & Local') return 'town'
  return 'city'
}

function getDecisionBucket(record: Pick<DashboardRecord, 'contactTitle' | 'adminLevel'>): keyof QualityLevel {
  const title = normalizeText(record.contactTitle)

  if (/\b(deputy|vice|assistant|associate)\b/i.test(title)) return 'mid'
  if (/\b(director|commissioner|secretary|president|chair(man|woman|person)?|chief|mayor|publisher|editor-in-chief|ceo)\b/i.test(title)) return 'senior'
  if (/\b(manager|head|lead|supervisor|editor|officer|coordinator)\b/i.test(title)) return 'mid'

  const level = normalizeText(record.adminLevel)
  if (level === 'Federal' || level === 'State') return 'senior'
  if (level === 'County') return 'mid'
  return 'junior'
}

function sortCountItems(map: Map<string, number>, limit?: number): RegionCountItem[] {
  const items = Array.from(map.entries())
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1]
      return a[0].localeCompare(b[0], 'en-US')
    })
    .map(([name, count]) => ({ name, count }))

  return typeof limit === 'number' ? items.slice(0, limit) : items
}

function buildQualityStats(records: DashboardRecord[]) {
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

function buildTargetCounts(records: DashboardRecord[], limit?: number) {
  const map = new Map<string, number>()

  records.forEach((record) => {
    const key = normalizeText(record.targetCategoryList)
    if (!key) return
    map.set(key, (map.get(key) || 0) + 1)
  })

  return sortCountItems(map, limit)
}

function buildCityCounts(records: DashboardRecord[], limit = 8) {
  const map = new Map<string, number>()

  records.forEach((record) => {
    const key = normalizeText(record.city)
    if (!isMeaningfulText(key)) return
    map.set(key, (map.get(key) || 0) + 1)
  })

  return sortCountItems(map, limit)
}

function calculateMaintenanceRate(total: number, maintained: number) {
  if (total <= 0) return 0
  return maintained / total
}

function calculateRelativeChange(current: number, previous: number) {
  if (previous <= 0) return current > 0 ? 1 : 0
  return (current - previous) / previous
}

function calculateRateDelta(current: number, previous: number) {
  return current - previous
}

function buildRegionDashboardAiContext(params: {
  regionName: string
  records: DashboardRecord[]
  activeTargetNames: Set<string>
  qualityStats: ReturnType<typeof buildQualityStats>
  quarterSeries: RegionMetricsWindow[]
  currentQuarterMetrics: RegionMetricsWindow
  organizationRows: RegionOrganizationStat[]
}): RegionDashboardAiInput {
  const {
    regionName,
    records,
    activeTargetNames,
    qualityStats,
    quarterSeries,
    currentQuarterMetrics,
    organizationRows,
  } = params

  const previousQuarterMetrics = quarterSeries.length > 1 ? quarterSeries[quarterSeries.length - 2] : null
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

  const targetList = Array.from(targetNames)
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

  const subMAs = organizationRows
    .filter((item) => item.name !== UNKNOWN_ORG_NAME)
    .map((item) => ({
      name: item.name,
      coverage: item.targetCoverageRate,
      visit: item.targetVisitCoverageRate,
      update: item.targetUpdateCoverageRate,
      total: item.total,
    }))

  return {
    regionName,
    periodLabel: currentQuarterMetrics.label,
    dataQuality: buildAiDataQuality(records),
    core: {
      totalRelations: currentQuarterMetrics.totalRecords,
      targetCoverage: currentQuarterMetrics.targetRelationshipCoverageRate,
      visitCoverage: currentQuarterMetrics.visitCoverageRate,
      updateCoverage: currentQuarterMetrics.updateCoverageRate,
      targetVisitCoverage: currentQuarterMetrics.targetVisitCoverageRate,
      targetUpdateCoverage: currentQuarterMetrics.targetUpdateCoverageRate,
    },
    delta: {
      totalRelations: previousQuarterMetrics
        ? calculateRelativeChange(currentQuarterMetrics.totalRecords, previousQuarterMetrics.totalRecords)
        : 0,
      targetCoverage: previousQuarterMetrics
        ? calculateRateDelta(
            currentQuarterMetrics.targetRelationshipCoverageRate,
            previousQuarterMetrics.targetRelationshipCoverageRate,
          )
        : 0,
      visitCoverage: previousQuarterMetrics
        ? calculateRateDelta(currentQuarterMetrics.visitCoverageRate, previousQuarterMetrics.visitCoverageRate)
        : 0,
      updateCoverage: previousQuarterMetrics
        ? calculateRateDelta(currentQuarterMetrics.updateCoverageRate, previousQuarterMetrics.updateCoverageRate)
        : 0,
      targetVisitCoverage: previousQuarterMetrics
        ? calculateRateDelta(currentQuarterMetrics.targetVisitCoverageRate, previousQuarterMetrics.targetVisitCoverageRate)
        : 0,
      targetUpdateCoverage: previousQuarterMetrics
        ? calculateRateDelta(currentQuarterMetrics.targetUpdateCoverageRate, previousQuarterMetrics.targetUpdateCoverageRate)
        : 0,
    },
    titleDistribution: {
      high: qualityStats.qualityLevel.senior,
      mid: qualityStats.qualityLevel.mid,
      low: qualityStats.qualityLevel.junior,
    },
    adminDistribution: {
      provincePlus: qualityStats.qualityRegion.central + qualityStats.qualityRegion.province,
      city: qualityStats.qualityRegion.city,
      district: qualityStats.qualityRegion.county,
      town: qualityStats.qualityRegion.town + qualityStats.qualityRegion.belowTown,
    },
    relationTypeDistribution: {
      government: qualityStats.qualityType.admin,
      media: qualityStats.qualityType.media,
      association: qualityStats.qualityType.assoc,
    },
    targetList,
    subMAs,
  }
}

function buildMetricsWindow(
  records: DashboardRecord[],
  activeTargetNames: Set<string>,
  start: Date,
  end: Date,
  identity: Pick<RegionMetricsWindow, 'key' | 'label' | 'year'> & Partial<Pick<RegionMetricsWindow, 'quarter'>>,
): RegionMetricsWindow {
  // Supports backfilled visits: even if a relationship was entered later, any interaction before the window ends
  // shows the relationship already existed then, so it counts toward that quarter's denominator and visit stats.
  const eligibleRecords = records.filter(record => existedBeforeEnd(record, end))
  const targetRecords = eligibleRecords.filter(record => isTrackableTargetCategory(record.targetCategoryList))
  const visitedRecords = eligibleRecords.filter(record => hasVisitWithinRange(record, start, end))
  const updatedRecords = eligibleRecords.filter(record => isDateWithinRange(record.lastConfirmedAt, start, end))
  const targetVisitedRecords = targetRecords.filter(record => hasVisitWithinRange(record, start, end))
  const targetUpdatedRecords = targetRecords.filter(record => isDateWithinRange(record.lastConfirmedAt, start, end))
  const targetPanel = buildTargetPanelData(buildTargetCounts(eligibleRecords, undefined), eligibleRecords.length, activeTargetNames)

  return {
    ...identity,
    totalRecords: eligibleRecords.length,
    targetRecords: targetRecords.length,
    visitCoverageRate: calculateMaintenanceRate(eligibleRecords.length, visitedRecords.length),
    visitedRecords: visitedRecords.length,
    updateCoverageRate: calculateMaintenanceRate(eligibleRecords.length, updatedRecords.length),
    updatedRecords: updatedRecords.length,
    targetRelationshipCoverageRate: targetPanel.overallCoverageRate,
    coveredTargetCategories: targetPanel.metCount,
    totalTargetCategories: targetPanel.totalTargetCategories,
    targetVisitCoverageRate: calculateMaintenanceRate(targetRecords.length, targetVisitedRecords.length),
    targetVisitedRecords: targetVisitedRecords.length,
    targetUpdateCoverageRate: calculateMaintenanceRate(targetRecords.length, targetUpdatedRecords.length),
    targetUpdatedRecords: targetUpdatedRecords.length,
  }
}

function buildQuarterSeries(records: DashboardRecord[], activeTargetNames: Set<string>, now = nowLocal()) {
  const { year: currentYear, quarter: currentQuarter } = getQuarterParts(now)
  const series: RegionMetricsWindow[] = []

  for (let year = DATA_START_YEAR; year <= currentYear; year += 1) {
    const quarterStart = year === DATA_START_YEAR ? DATA_START_QUARTER : 1
    const quarterEnd = year === currentYear ? currentQuarter : 4

    for (let quarter = quarterStart; quarter <= quarterEnd; quarter += 1) {
      const range = getQuarterRangeByParts(year, quarter)
      const effectiveEnd = clampRangeEnd(range.end, now)
      if (effectiveEnd <= range.start) continue

      series.push(
        buildMetricsWindow(records, activeTargetNames, range.start, effectiveEnd, {
          key: `${year}-Q${quarter}`,
          label: `${year} Q${quarter}`,
          year,
          quarter,
        }),
      )
    }
  }

  return series
}

function buildOrganizationStatsForQuarter(
  records: DashboardRecord[],
  orgNames: string[],
  activeTargetNames: Set<string>,
  year: number,
  quarter: number,
  now = nowLocal(),
): RegionOrganizationStat[] {
  const range = getQuarterRangeByParts(year, quarter)
  const effectiveEnd = clampRangeEnd(range.end, now)
  if (effectiveEnd <= range.start) return []

  const recordsByOrg = new Map<string, DashboardRecord[]>()
  records
    .filter(record => existedBeforeEnd(record, effectiveEnd) && isValidMaintainerOrgLabel(record.ownerOrgName))
    .forEach((record) => {
      const list = recordsByOrg.get(record.ownerOrgName)
      if (list) list.push(record)
      else recordsByOrg.set(record.ownerOrgName, [record])
    })

  return orgNames.map(orgName =>
    buildOrganizationStat(
      orgName,
      'ma',
      recordsByOrg.get(orgName) ?? [],
      effectiveEnd.getTime(),
      activeTargetNames,
      { start: range.start, end: effectiveEnd },
    ),
  )
}

function buildOrganizationStat(
  name: string,
  kind: 'office' | 'ma',
  records: DashboardRecord[],
  now: number,
  activeTargetNames: Set<string>,
  currentQuarterRange: { start: Date; end: Date },
): RegionOrganizationStat {
  const maintainedCount = records.filter(record => isMaintainedWithinWindow(record.lastConfirmedAt, now)).length
  const targetRecords = records.filter(record => isTrackableTargetCategory(record.targetCategoryList))
  const targetMaintainedCount = targetRecords.filter(record => isMaintainedWithinWindow(record.lastConfirmedAt, now)).length
  const visitedRecords = records.filter(record => hasVisitWithinRange(record, currentQuarterRange.start, currentQuarterRange.end)).length
  const updatedRecords = records.filter(record => record.lastConfirmedAt >= currentQuarterRange.start && record.lastConfirmedAt < currentQuarterRange.end).length
  const targetPanel = buildTargetPanelData(buildTargetCounts(records, undefined), records.length, activeTargetNames)
  const visitedTargetRecords = targetRecords.filter(record => hasVisitWithinRange(record, currentQuarterRange.start, currentQuarterRange.end))
  const updatedTargetRecords = targetRecords.filter(record => record.lastConfirmedAt >= currentQuarterRange.start && record.lastConfirmedAt < currentQuarterRange.end)
  const cityCount = new Set(
    records
      .map(record => normalizeText(record.city))
      .filter(city => isMeaningfulText(city)),
  ).size
  const qualityStats = buildQualityStats(records)

  return {
    name,
    kind,
    total: records.length,
    targetCount: targetRecords.length,
    totalTargetCategories: targetPanel.totalTargetCategories,
    targetCoverageRate: targetPanel.overallCoverageRate,
    coveredTargetCategories: targetPanel.metCount,
    targetVisitCoverageRate: calculateMaintenanceRate(targetRecords.length, visitedTargetRecords.length),
    targetVisitedCategories: visitedTargetRecords.length,
    targetUpdateCoverageRate: calculateMaintenanceRate(targetRecords.length, updatedTargetRecords.length),
    targetUpdatedCategories: updatedTargetRecords.length,
    overallVisitRate: calculateMaintenanceRate(records.length, visitedRecords),
    visitedRecords,
    overallUpdateRate: calculateMaintenanceRate(records.length, updatedRecords),
    updatedRecords,
    maintenanceRate: calculateMaintenanceRate(records.length, maintainedCount),
    targetMaintenanceRate: calculateMaintenanceRate(targetRecords.length, targetMaintainedCount),
    overdueCount: records.length - maintainedCount,
    cityCount,
    qualityLevel: qualityStats.qualityLevel,
    qualityRegion: qualityStats.qualityRegion,
    qualityType: qualityStats.qualityType,
    topTargets: buildTargetCounts(records, 6),
    topCities: buildCityCounts(records, 4),
  }
}

async function loadAnnouncements(regionName: string): Promise<RegionAnnouncementItem[]> {
  try {
    const now = nowLocal()
    const visibility = buildAnnouncementSqlWhere({
      region: regionName,
      roles: ['ALL', 'REGION'],
      now,
    })
    const rows = normalizeRawValue(
      await prisma.$queryRawUnsafe<RawAnnouncementRow[]>(
        `SELECT id, title, content, priority, createdAt, expiresAt
           FROM announcements
          WHERE ${visibility.sql}
          ORDER BY createdAt DESC
          LIMIT 24`,
        ...visibility.params,
      ),
    )

    return rows
      .map((row) => {
        const parsed = parsePinnedAnnouncementTitle(row.title)
        const priority: RegionAnnouncementItem['priority'] =
          row.priority === 'urgent' || row.priority === 'high' ? row.priority : 'normal'
        const status: RegionAnnouncementItem['status'] = 'published'

        return {
          id: Number(row.id),
          title: parsed.title || 'Untitled announcement',
          content: normalizeText(row.content),
          priority,
          isPinned: parsed.isPinned,
          status,
          scheduledAt: null,
          createdAt: parseLocalDate(row.createdAt)?.toISOString() || '',
          expiresAt: parseLocalDate(row.expiresAt)?.toISOString() || null,
        }
      })
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1
        return (parseLocalDate(b.createdAt)?.getTime() || 0) - (parseLocalDate(a.createdAt)?.getTime() || 0)
      })
      .slice(0, 6)
  } catch {
    return []
  }
}

async function loadMaintenanceHistory(regionName: string): Promise<RegionMaintenanceHistoryItem[]> {
  try {
    const rows = normalizeRawValue(
      await prisma.$queryRawUnsafe<RawSnapshotRow[]>(
        `SELECT year, quarter, maintenanceRate, targetCoverage, totalRecords, updatedRecords, createdAt
           FROM quarterly_metric_snapshots
          WHERE region = ?
            AND COALESCE(localOffice, '') = ''
          ORDER BY year DESC, quarter DESC, createdAt DESC`,
        regionName,
      ),
    )

    const deduped = new Map<string, RawSnapshotRow>()
    rows.forEach((row) => {
      const key = `${row.year}-${row.quarter}`
      if (!deduped.has(key)) deduped.set(key, row)
    })

    return Array.from(deduped.values())
      .map(row => ({
        label: `${Number(row.year)} Q${Number(row.quarter)}`,
        maintenanceRate: Number(row.maintenanceRate || 0),
        targetMaintenanceRate: Number(row.targetCoverage || 0),
        totalRecords: Number(row.totalRecords || 0),
        updatedRecords: Number(row.updatedRecords || 0),
        source: 'snapshot' as const,
      }))
      .slice(0, 6)
  } catch {
    return []
  }
}

async function loadPendingApprovals(regionName: string) {
  const pendingWhere = { region: regionName, status: 'pending' }

  const [
    updateCount,
    deleteCount,
    transferCount,
    updateItems,
    deleteItems,
    transferItems,
  ] = await Promise.all([
    prisma.updateRequest.count({ where: pendingWhere }),
    prisma.deleteRequest.count({ where: pendingWhere }),
    prisma.transferRequest.count({ where: pendingWhere }),
    prisma.updateRequest.findMany({
      where: pendingWhere,
      take: 4,
      orderBy: { createdAt: 'desc' },
      include: {
        requestedBy: { select: { displayName: true, localOffice: true } },
        record: { select: { orgName: true, contactName: true } },
      },
    }),
    prisma.deleteRequest.findMany({
      where: pendingWhere,
      take: 4,
      orderBy: { createdAt: 'desc' },
      include: {
        requestedBy: { select: { displayName: true, localOffice: true } },
        record: { select: { orgName: true, contactName: true } },
      },
    }),
    prisma.transferRequest.findMany({
      where: pendingWhere,
      take: 4,
      orderBy: { createdAt: 'desc' },
      include: {
        requestedBy: { select: { displayName: true, localOffice: true } },
        fromUser: { select: { displayName: true } },
        toUser: { select: { displayName: true } },
      },
    }),
  ])

  const items: RegionPendingApprovalItem[] = [
    ...updateItems.map(item => ({
      id: item.id,
      type: 'update' as const,
      title: `Edit: ${item.record?.orgName || 'Unnamed org'}${item.record?.contactName ? ` / ${item.record.contactName}` : ''}`,
      applicant: item.requestedBy?.displayName || 'Unknown requester',
      localOffice: item.requestedBy?.localOffice || '',
      createdAt: item.createdAt.toISOString(),
    })),
    ...deleteItems.map(item => ({
      id: item.id,
      type: 'delete' as const,
      title: `Delete: ${item.record?.orgName || 'Unnamed org'}${item.record?.contactName ? ` / ${item.record.contactName}` : ''}`,
      applicant: item.requestedBy?.displayName || 'Unknown requester',
      localOffice: item.requestedBy?.localOffice || '',
      createdAt: item.createdAt.toISOString(),
    })),
    ...transferItems.map(item => ({
      id: item.id,
      type: 'transfer' as const,
      title: `Transfer: ${item.fromUser?.displayName || 'Previous owner'} → ${item.toUser?.displayName || 'New owner'}`,
      applicant: item.requestedBy?.displayName || 'Unknown requester',
      localOffice: item.requestedBy?.localOffice || '',
      createdAt: item.createdAt.toISOString(),
    })),
  ]
    .sort((a, b) => (parseLocalDate(b.createdAt)?.getTime() || 0) - (parseLocalDate(a.createdAt)?.getTime() || 0))
    .slice(0, 8)

  return {
    updateCount,
    deleteCount,
    transferCount,
    total: updateCount + deleteCount + transferCount,
    items,
  }
}

export async function resolveRegionDashboardName(preferredRegionName = '') {
  const normalizedPreferred = normalizeText(preferredRegionName)
  if (normalizedPreferred) return normalizedPreferred

  const topRegion = await prisma.prmRecord.groupBy({
    by: ['region'],
    where: { isDeleted: false, region: { not: '' } },
    _count: { id: true },
    orderBy: { _count: { id: 'desc' } },
    take: 1,
  })

  return topRegion[0]?.region || 'California'
}

export async function buildRegionDashboardData(
  regionName: string,
  organizationQuarter?: { year: number; quarter: number },
): Promise<RegionDashboardData> {
  const [records, activeTargetCategories, employeeAnomalyCount, infoAnomalyCount, configuredOrgs] = await Promise.all([
    prisma.prmRecord.findMany({
      where: { isDeleted: false, relationStatus: { in: ['NORMAL', 'Normal'] }, region: regionName },
      select: {
        id: true,
        city: true,
        stakeholderType: true,
        adminLevel: true,
        targetCategory: { select: { name: true } },
        maintainerOrg: true,
        maintainerMilitaryBranchName: true,
        maintainerSecondaryOrgName: true,
        ownerOrg: { select: { orgName: true } },
        contactTitle: true,
        priority: true,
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
    prisma.prmRecord.count({ where: { isDeleted: false, relationStatus: { in: ['EMPLOYEE_ANOMALY', 'Owner Inactive', 'Owner Inactive'] }, region: regionName } }),
    prisma.prmRecord.count({ where: { isDeleted: false, relationStatus: { in: ['INFO_ANOMALY', 'Incomplete Info'] }, region: regionName } }),
    prisma.orgDict.findMany({
      where: { isActive: true, region: regionName },
      orderBy: [{ sortOrder: 'asc' }, { orgName: 'asc' }],
      select: { orgName: true },
    }),
  ])

  const normalizedRecords: DashboardRecord[] = records.map(r => ({
    ...r,
    maintainerOrg: buildMaintainerOrgDisplayFromStoredFields(r),
    ownerOrgName: normalizeText((r as any).ownerOrg?.orgName),
    targetCategoryList: isInsufficientTargetName((r as any).targetCategory?.name) ? '' : ((r as any).targetCategory?.name || ''),
    visitDates: ((r as any).interactions || [])
      .map((item: { date?: string | null; dateDt?: Date | null }) => parseVisitDate(item.dateDt || item.date))
      .filter((date: Date | null): date is Date => !!date),
  }))

  const dataStart = getDataStartDate()
  const validRecords = normalizedRecords.filter(r => r.createdAt >= dataStart)

  const nowDate = nowLocal()
  const now = nowDate.getTime()
  const currentQuarterRange = getQuarterRange(nowDate)
  const maintainedRecords = validRecords.filter(record => isMaintainedWithinWindow(record.lastConfirmedAt, now))
  const targetRecords = validRecords.filter(record => isTrackableTargetCategory(record.targetCategoryList))
  const targetMaintainedRecords = targetRecords.filter(record => isMaintainedWithinWindow(record.lastConfirmedAt, now))
  const activeTargetNames = new Set(
    activeTargetCategories
      .map(item => normalizeText(item.name))
      .filter(isTrackableTargetCategory),
  )
  const qualityStats = buildQualityStats(validRecords)
  const cityDistribution = buildCityCounts(validRecords, 8)
  const overviewTargetList = buildTargetCounts(validRecords, undefined)
  const overviewTargetPanel = buildTargetPanelData(overviewTargetList, validRecords.length, activeTargetNames)

  // Group by the level-2 org the relationship formally belongs to (ownerOrg), matching the record list filter and the orgDict used by member management.
  const groupedOrganizations = new Map<string, DashboardRecord[]>()
  validRecords.forEach((record) => {
    const org = record.ownerOrgName
    if (!isValidMaintainerOrgLabel(org)) return
    const list = groupedOrganizations.get(org)
    if (list) {
      list.push(record)
    } else {
      groupedOrganizations.set(org, [record])
    }
  })

  // Config-driven: start from the orgDict table, then merge in orgs that appear in the data but are not configured
  const configuredOrgNames = configuredOrgs.map(o => normalizeText(o.orgName)).filter(Boolean)
  const dataOnlyOrgNames = Array.from(groupedOrganizations.keys())
    .filter(name => name !== UNKNOWN_ORG_NAME && !configuredOrgNames.includes(name))
    .sort((a, b) => (groupedOrganizations.get(b)?.length || 0) - (groupedOrganizations.get(a)?.length || 0))
  const orgNames = [...configuredOrgNames, ...dataOnlyOrgNames]

  const organizationRows: RegionOrganizationStat[] = orgNames.map(orgName =>
    buildOrganizationStat(orgName, 'ma', groupedOrganizations.get(orgName) ?? [], now, activeTargetNames, currentQuarterRange)
  )

  const overviewTypeCounts = {
    admin: 0,
    media: 0,
    assoc: 0,
    other: 0,
  }

  validRecords.forEach((record) => {
    overviewTypeCounts[record.targetCategoryList ? segmentGroupOf(record.targetCategoryList) : getTypeBucket(record.stakeholderType)] += 1
  })

  const quarterSeries = buildQuarterSeries(validRecords, activeTargetNames, nowDate)
  const selectedOrganizationRows = organizationQuarter
    ? buildOrganizationStatsForQuarter(
        validRecords,
        orgNames,
        activeTargetNames,
        organizationQuarter.year,
        organizationQuarter.quarter,
        nowDate,
      )
    : organizationRows
  const currentQuarterMetrics =
    quarterSeries[quarterSeries.length - 1] ||
    buildMetricsWindow(validRecords, activeTargetNames, currentQuarterRange.start, clampRangeEnd(currentQuarterRange.end, nowDate), {
      key: getQuarterLabel(nowDate),
      label: getQuarterLabel(nowDate),
      year: getLocalQuarterParts(nowDate).year,
      quarter: getLocalQuarterParts(nowDate).quarter,
    })
  const history = await loadMaintenanceHistory(regionName)
  const announcements = await loadAnnouncements(regionName)
  const pendingApprovals = await loadPendingApprovals(regionName)

  const unassignedOrgCount = validRecords.filter(
    (record) => !isValidMaintainerOrgLabel(record.ownerOrgName),
  ).length

  const organizations: RegionOrganizationStat[] = [
    buildOrganizationStat(regionName, 'office', validRecords, now, activeTargetNames, currentQuarterRange),
    ...selectedOrganizationRows,
  ]
  const aiContext = buildRegionDashboardAiContext({
    regionName,
    records: validRecords,
    activeTargetNames,
    qualityStats,
    quarterSeries,
    currentQuarterMetrics,
    organizationRows,
  })

  return {
    regionName,
    unassignedOrgCount,
    lastUpdatedAt: validRecords[0]?.lastConfirmedAt?.toISOString() || null,
    aiContext,
    overview: {
      total: normalizedRecords.length,
      targetCount: targetRecords.length,
      maintainedCount: maintainedRecords.length,
      targetMaintainedCount: targetMaintainedRecords.length,
      overdueCount: normalizedRecords.length - maintainedRecords.length,
      maintenanceRate: calculateMaintenanceRate(normalizedRecords.length, maintainedRecords.length),
      targetMaintenanceRate: calculateMaintenanceRate(targetRecords.length, targetMaintainedRecords.length),
      cityCount: cityDistribution.length,
      organizationCount: organizationRows.filter(item => item.name !== UNKNOWN_ORG_NAME).length,
      typeShare: (Object.keys(TYPE_META) as Array<keyof typeof TYPE_META>).map(key => ({
        name: TYPE_META[key].label,
        count: overviewTypeCounts[key],
        color: TYPE_META[key].color,
      })),
      topTargets: buildTargetCounts(normalizedRecords, 8),
      targetList: overviewTargetList,
      targetPanel: overviewTargetPanel,
      qualityLevel: qualityStats.qualityLevel,
      qualityRegion: qualityStats.qualityRegion,
      qualityType: qualityStats.qualityType,
      quarterMetrics: {
        totalRecords: currentQuarterMetrics.totalRecords,
        visitCoverageRate: currentQuarterMetrics.visitCoverageRate,
        visitedRecords: currentQuarterMetrics.visitedRecords,
        updateCoverageRate: currentQuarterMetrics.updateCoverageRate,
        updatedRecords: currentQuarterMetrics.updatedRecords,
        targetRelationshipCoverageRate: currentQuarterMetrics.targetRelationshipCoverageRate,
        coveredTargetCategories: currentQuarterMetrics.coveredTargetCategories,
        totalTargetCategories: currentQuarterMetrics.totalTargetCategories,
        targetVisitCoverageRate: currentQuarterMetrics.targetVisitCoverageRate,
        targetVisitedRecords: currentQuarterMetrics.targetVisitedRecords,
        targetUpdateCoverageRate: currentQuarterMetrics.targetUpdateCoverageRate,
        targetUpdatedRecords: currentQuarterMetrics.targetUpdatedRecords,
      },
    },
    organizations,
    cityDistribution,
    cityCounts: buildCityCounts(validRecords, 500),
    maintenance: {
      quarterLabel: getQuarterLabel(),
      history,
      hasSnapshotHistory: history.length > 0,
      quarterSeries,
    },
    announcements,
    pendingApprovals,
    anomalyCounts: { employee: employeeAnomalyCount, info: infoAnomalyCount },
  }
}
