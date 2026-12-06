'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'
import type { Icon as LucideIcon } from '@phosphor-icons/react'
import {
  Pulse,
  Warning,
  ChartBar,
  Bell,
  Buildings,
  CheckCircle,
  CaretLeft,
  CaretRight,
  CaretDown,
  CaretUp,
  ClipboardText,
  Stack,
  Plus,
  ArrowClockwise,
  MagnifyingGlass,
  ShieldWarning,
  Target,
  Trophy,
  Strategy,
  Question,
  X,
  Bank,
} from '@phosphor-icons/react'
import { useAuth } from '@/components/AuthProvider'
import DropdownSelect from '@/components/DropdownSelect'
import Toast from '@/components/Toast'
import { OrbitLogoLoader, TableSkeleton, startProgress, doneProgress } from '@/components/loading'
import { getAnnouncementReadIds, markAnnouncementRead, subscribeAnnouncementReadChange } from '@/lib/announcementRead'
import { ANNOUNCEMENTS_ENABLED } from '@/lib/featureFlags'
import type { AiInsightResponse } from '@/lib/ai/types'
import { getAiInsightContextCacheKey, readAiInsightCache, writeAiInsightCache } from '@/lib/dashboard/aiInsightCache'
import type { HQDashboardData, HQGeoCoverage, HQMetricsWindow, HQRegionComparisonStat, HQSummaryMetrics } from '@/lib/dashboard/hqDashboardTypes'
import { summarizeCityStateCoverage } from '@/lib/geo/coverage'
import SectionHeader from '../shared/SectionHeader'
import { AnnouncementBell } from '@/components/announcements/AnnouncementBell'
import UsRegionMap from './UsRegionMap'
import { ComparisonTable, KeyMetricsPanel, RelationshipMixPanel, TargetCoveragePanel as RelTargetCoveragePanel, useRelationshipInsights } from '../shared/RelationshipPanels'
import { buildTargetPanelData, CORE_TARGET_TOTAL, type TargetPanelData } from '@/lib/dashboard/targetPanelConfig'
import { REGION_OPTIONS } from '@/lib/constants'
import { useCountUp } from '@/components/motion/useCountUp'
const AlertTriangle = Warning;
const BarChart3 = ChartBar;
const Building2 = Buildings;
const Landmark = Bank;
const CircleCheckBig = CheckCircle;
const ChevronLeft = CaretLeft;
const ChevronRight = CaretRight;
const ChevronDown = CaretDown;
const ChevronUp = CaretUp;
const ClipboardList = ClipboardText;
const Layers3 = Stack;
const RefreshCw = ArrowClockwise;
const Search = MagnifyingGlass;
const ShieldAlert = ShieldWarning;
const StrategyIcon = Strategy;
const PlusIcon = Plus;

const LOCAL_REGION_OPTIONS = REGION_OPTIONS.map(name => ({
  value: name,
  label: name,
}))

const TD: React.CSSProperties = {
  padding: '11px 12px',
  fontSize: 12,
  borderBottom: '1px solid rgba(255,255,255,0.05)',
  verticalAlign: 'middle',
}

const TH: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: '0.04em',
  color: 'var(--text-secondary)',
  textAlign: 'left',
  background: 'transparent',
  borderBottom: '1px solid rgba(255,255,255,0.06)',
  whiteSpace: 'nowrap',
}

type HQTabId = 'overview' | 'hq' | 'regions' | 'local' | 'announcements'
type PeriodMode = 'quarter'
type PeriodControlKey = 'overviewMetrics' | 'overviewStructure' | 'hqMetrics' | 'hqStructure' | 'regionsComparison'
type SummaryTone = 'default' | 'success' | 'warning' | 'error' | 'info'
type HQAnnouncementView = 'all' | 'sent' | 'draft'
type FeatureMetricCardModel = {
  label: string
  value: string
  icon: LucideIcon
  color: string
  glow: string
  /** Extra notes on how the metric is calculated, shown in the tooltip next to the title */
  tooltip?: string
}
type RateSummaryCardModel = {
  label: string
  value: string
  icon: LucideIcon
  tone: SummaryTone
}
type PeriodControlState = {
  mode: PeriodMode
  quarterIndex: number
}

type HQMaintenanceSeries = HQDashboardData['maintenance']['overview']

const SUMMARY_TONES = {
  default: { color: 'var(--brand-400)', soft: 'var(--brand-soft)' },
  success: { color: 'var(--success)', soft: 'var(--success-soft)' },
  warning: { color: 'var(--warning)', soft: 'var(--warning-soft)' },
  error: { color: 'var(--error)', soft: 'var(--error-soft)' },
  info: { color: '#38bdf8', soft: 'rgba(56, 189, 248, 0.16)' },
} as const

const EMPTY_QUALITY_LEVEL: HQSummaryMetrics['qualityLevel'] = { senior: 0, mid: 0, junior: 0 }
const EMPTY_QUALITY_REGION: HQSummaryMetrics['qualityRegion'] = { central: 0, province: 0, city: 0, county: 0, town: 0, belowTown: 0 }
const EMPTY_QUALITY_TYPE: HQSummaryMetrics['qualityType'] = { admin: 0, media: 0, assoc: 0, other: 0 }

function toFiniteNumber(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function clampRate(value: unknown, fallback = 0) {
  const rate = toFiniteNumber(value, fallback)
  return Math.min(1, Math.max(0, rate))
}

function getCurrentQuarterMeta(date = new Date()) {
  const quarter = (Math.floor(date.getMonth() / 3) + 1) as 1 | 2 | 3 | 4
  return {
    key: `${date.getFullYear()}-Q${quarter}`,
    label: `${date.getFullYear()} Q${quarter}`,
    year: date.getFullYear(),
    quarter,
  }
}

function createMetricsWindow(
  summary: Pick<HQSummaryMetrics, 'totalRelations' | 'targetCoverageRate' | 'maintenanceRate' | 'updateRate' | 'targetMaintenanceRate' | 'targetUpdateRate'>,
  label = getCurrentQuarterMeta().label,
): HQMetricsWindow {
  const meta = getCurrentQuarterMeta()

  return {
    key: meta.key,
    label,
    year: meta.year,
    quarter: meta.quarter,
    totalRecords: Math.max(0, Math.round(toFiniteNumber(summary.totalRelations))),
    visitCoverageRate: clampRate(summary.maintenanceRate),
    updateCoverageRate: clampRate(summary.updateRate),
    targetRelationshipCoverageRate: clampRate(summary.targetCoverageRate),
    targetVisitCoverageRate: clampRate(summary.targetMaintenanceRate),
    targetUpdateCoverageRate: clampRate(summary.targetUpdateRate),
  }
}

function createMaintenanceSeries(window: HQMetricsWindow): HQMaintenanceSeries {
  return {
    quarterSeries: [window],
  }
}

function normalizeTargetList(input: unknown, totalRelations: number): HQSummaryMetrics['targetList'] {
  if (!Array.isArray(input)) return []

  return input
    .map((item) => {
      if (!item || typeof item !== 'object') return null
      const name = typeof item.name === 'string' ? item.name : ''
      if (!name) return null
      const count = Math.max(0, Math.round(toFiniteNumber((item as { count?: unknown }).count)))
      const ratio = 'ratio' in item && typeof item.ratio === 'number'
        ? clampRate(item.ratio)
        : totalRelations > 0
          ? Math.min(1, count / totalRelations)
          : 0

      return { name, count, ratio }
    })
    .filter((item): item is HQSummaryMetrics['targetList'][number] => Boolean(item))
}

function sumQualityLevel(items: Array<{ qualityLevel?: HQSummaryMetrics['qualityLevel'] }>) {
  return items.reduce((acc, item) => ({
    senior: acc.senior + toFiniteNumber(item.qualityLevel?.senior),
    mid: acc.mid + toFiniteNumber(item.qualityLevel?.mid),
    junior: acc.junior + toFiniteNumber(item.qualityLevel?.junior),
  }), { ...EMPTY_QUALITY_LEVEL })
}

function sumQualityRegion(items: Array<{ qualityRegion?: HQSummaryMetrics['qualityRegion'] }>) {
  return items.reduce((acc, item) => ({
    central: acc.central + toFiniteNumber(item.qualityRegion?.central),
    province: acc.province + toFiniteNumber(item.qualityRegion?.province),
    city: acc.city + toFiniteNumber(item.qualityRegion?.city),
    county: acc.county + toFiniteNumber(item.qualityRegion?.county),
    town: acc.town + toFiniteNumber(item.qualityRegion?.town),
    belowTown: acc.belowTown + toFiniteNumber(item.qualityRegion?.belowTown),
  }), { ...EMPTY_QUALITY_REGION })
}

function sumQualityType(items: Array<{ qualityType?: HQSummaryMetrics['qualityType'] }>) {
  return items.reduce((acc, item) => ({
    admin: acc.admin + toFiniteNumber(item.qualityType?.admin),
    media: acc.media + toFiniteNumber(item.qualityType?.media),
    assoc: acc.assoc + toFiniteNumber(item.qualityType?.assoc),
    other: acc.other + toFiniteNumber(item.qualityType?.other),
  }), { ...EMPTY_QUALITY_TYPE })
}

function scaleQualityLevel(level: HQSummaryMetrics['qualityLevel'], ratio: number): HQSummaryMetrics['qualityLevel'] {
  return {
    senior: Math.round(level.senior * ratio),
    mid: Math.round(level.mid * ratio),
    junior: Math.round(level.junior * ratio),
  }
}

function scaleQualityRegion(region: HQSummaryMetrics['qualityRegion'], ratio: number): HQSummaryMetrics['qualityRegion'] {
  return {
    central: Math.round(region.central * ratio),
    province: Math.round(region.province * ratio),
    city: Math.round(region.city * ratio),
    county: Math.round(region.county * ratio),
    town: Math.round(region.town * ratio),
    belowTown: Math.round(region.belowTown * ratio),
  }
}

function scaleQualityType(type: HQSummaryMetrics['qualityType'], ratio: number): HQSummaryMetrics['qualityType'] {
  return {
    admin: Math.round(type.admin * ratio),
    media: Math.round(type.media * ratio),
    assoc: Math.round(type.assoc * ratio),
    other: Math.round(type.other * ratio),
  }
}

function coerceSummaryMetrics(input: unknown): HQSummaryMetrics {
  const source = input && typeof input === 'object' ? input as Partial<HQSummaryMetrics> : {}
  const totalRelations = Math.max(0, Math.round(toFiniteNumber(source.totalRelations)))
  const targetList = normalizeTargetList(source.targetList, totalRelations)
  const targetPanel = source.targetPanel && typeof source.targetPanel === 'object'
    ? source.targetPanel as HQSummaryMetrics['targetPanel']
    : undefined
  const totalTargetCategories = Math.max(
    0,
    Math.round(toFiniteNumber(source.totalTargetCategories, toFiniteNumber(targetPanel?.totalTargetCategories, CORE_TARGET_TOTAL))),
  )
  const sourceCovered = typeof source.coveredTargetCategories === 'number'
    ? Math.round(toFiniteNumber(source.coveredTargetCategories))
    : Math.round(toFiniteNumber(targetPanel?.metCount))
  const coveredTargetCategories = Math.min(totalTargetCategories, Math.max(0, sourceCovered))

  return {
    totalRelations,
    totalTargetCategories,
    coveredTargetCategories,
    targetCoverageRate: clampRate(source.targetCoverageRate, targetPanel?.overallCoverageRate ?? 0),
    maintenanceRate: clampRate(source.maintenanceRate),
    updateRate: clampRate(source.updateRate),
    targetMaintenanceRate: clampRate(source.targetMaintenanceRate),
    targetUpdateRate: clampRate(source.targetUpdateRate),
    qualityLevel: source.qualityLevel ?? { ...EMPTY_QUALITY_LEVEL },
    qualityRegion: source.qualityRegion ?? { ...EMPTY_QUALITY_REGION },
    qualityType: source.qualityType ?? { ...EMPTY_QUALITY_TYPE },
    targetList,
    targetPanel,
  }
}

function coerceRegionStat(input: unknown): HQRegionComparisonStat | null {
  if (!input || typeof input !== 'object') return null
  const source = input as Partial<HQRegionComparisonStat> & { total?: unknown; targetCoverage?: unknown }
  const name = typeof source.name === 'string' ? source.name : ''
  if (!name) return null

  const summary = coerceSummaryMetrics({
    ...source,
    totalRelations: 'totalRelations' in source ? source.totalRelations : source.total,
    targetCoverageRate: 'targetCoverageRate' in source ? source.targetCoverageRate : source.targetCoverage,
  })

  return {
    name,
    ...summary,
    topCities: Array.isArray(source.topCities)
      ? source.topCities
          .map((item) => {
            if (!item || typeof item !== 'object' || typeof item.name !== 'string') return null
            return { name: item.name, count: Math.max(0, Math.round(toFiniteNumber(item.count))) }
          })
          .filter((item): item is HQRegionComparisonStat['topCities'][number] => Boolean(item))
      : [],
    quarterSeries: Array.isArray(source.quarterSeries)
      ? source.quarterSeries.map(coerceMetricsWindow).filter((item): item is HQMetricsWindow => Boolean(item))
      : [],
    cityCount: typeof source.cityCount === 'number' ? source.cityCount : undefined,
    stateCounts: source.stateCounts && typeof source.stateCounts === 'object' ? source.stateCounts : undefined,
  }
}

function coerceMetricsWindow(input: unknown): HQMetricsWindow | null {
  if (!input || typeof input !== 'object') return null
  const source = input as Partial<HQMetricsWindow>
  const meta = getCurrentQuarterMeta()

  return {
    key: typeof source.key === 'string' ? source.key : meta.key,
    label: typeof source.label === 'string' ? source.label : meta.label,
    year: Math.max(2000, Math.round(toFiniteNumber(source.year, meta.year))),
    quarter: source.quarter === 1 || source.quarter === 2 || source.quarter === 3 || source.quarter === 4 ? source.quarter : meta.quarter,
    totalRecords: Math.max(0, Math.round(toFiniteNumber(source.totalRecords))),
    visitCoverageRate: clampRate(source.visitCoverageRate),
    updateCoverageRate: clampRate(source.updateCoverageRate),
    targetRelationshipCoverageRate: clampRate(source.targetRelationshipCoverageRate),
    targetVisitCoverageRate: clampRate(source.targetVisitCoverageRate),
    targetUpdateCoverageRate: clampRate(source.targetUpdateCoverageRate),
  }
}

function ensureMaintenanceSeries(input: unknown, summary: HQSummaryMetrics, label: string): HQMaintenanceSeries {
  const source = input && typeof input === 'object' ? input as Partial<HQMaintenanceSeries> : {}
  const quarterSeries = Array.isArray(source.quarterSeries) ? source.quarterSeries.map(coerceMetricsWindow).filter((item): item is HQMetricsWindow => Boolean(item)) : []

  if (quarterSeries.length) {
    return { quarterSeries }
  }

  return createMaintenanceSeries(createMetricsWindow(summary, label))
}

function coerceAnnouncements(input: unknown): HQDashboardData['announcements'] {
  if (!Array.isArray(input)) return []

  return input.reduce<HQDashboardData['announcements']>((acc, item) => {
    if (!item || typeof item !== 'object') return acc
    const source = item as Record<string, unknown>
    const title = typeof source.title === 'string' ? source.title : ''
    const content = typeof source.content === 'string' ? source.content : ''
    if (!title || !content) return acc

    const announcement: HQDashboardData['announcements'][number] = {
      id: Math.max(0, Math.round(toFiniteNumber(source.id))),
      title,
      content,
      priority: source.priority === 'high' || source.priority === 'urgent' ? source.priority : 'normal',
      isPinned: source.isPinned === true ? true : undefined,
      status: source.status === 'draft' || source.status === 'scheduled' ? source.status : 'published',
      scheduledAt: typeof source.scheduledAt === 'string' ? source.scheduledAt : null,
      createdAt: typeof source.createdAt === 'string'
        ? source.createdAt
        : typeof source.publishedAt === 'string'
          ? source.publishedAt
          : new Date().toISOString(),
      expiresAt: typeof source.expiresAt === 'string' ? source.expiresAt : null,
      targetRegion: typeof source.targetRegion === 'string' ? source.targetRegion : undefined,
    }
    acc.push(announcement)
    return acc
  }, [])
}

function createFallbackTargetPanel(metrics: HQSummaryMetrics): TargetPanelData {
  return {
    coreItems: [],
    otherItem: { count: 0, ratio: 0 },
    metCount: metrics.coveredTargetCategories,
    totalTargetCategories: metrics.totalTargetCategories,
    overallCoverageRate: metrics.targetCoverageRate,
    totalRelations: metrics.totalRelations,
  }
}

function buildFallbackAiContext(summary: HQSummaryMetrics, periodLabel: string, regions: HQRegionComparisonStat[]): HQDashboardData['overview']['aiContext'] {
  return {
    regionName: 'HQ HQ',
    periodLabel,
    core: {
      totalRelations: summary.totalRelations,
      targetCoverage: summary.targetCoverageRate,
      visitCoverage: summary.maintenanceRate,
      updateCoverage: summary.updateRate,
      targetVisitCoverage: summary.targetMaintenanceRate,
      targetUpdateCoverage: summary.targetUpdateRate,
    },
    delta: {
      totalRelations: 0,
      targetCoverage: 0,
      visitCoverage: 0,
      updateCoverage: 0,
      targetVisitCoverage: 0,
      targetUpdateCoverage: 0,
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
    targetList: summary.targetList,
    subMAs: regions.map((region) => ({
      name: region.name,
      coverage: region.targetCoverageRate,
      visit: region.maintenanceRate,
      update: region.updateRate,
      total: region.totalRelations,
    })),
  }
}

function normalizeLegacyHQDashboardData(input: Record<string, unknown>): HQDashboardData {
  const regionRows = Array.isArray(input.regionData) ? input.regionData.map(coerceRegionStat).filter((item): item is HQRegionComparisonStat => Boolean(item)) : []
  const legacyOverview = input.overview && typeof input.overview === 'object' ? input.overview as Record<string, unknown> : {}
  const totalRelations = Math.max(0, Math.round(toFiniteNumber(legacyOverview.total)))
  const hqTotalRelations = Math.max(0, Math.round(toFiniteNumber(legacyOverview.hqCount)))
  const overviewTargetList = normalizeTargetList(
    Array.isArray(legacyOverview.targetListByType)
      ? legacyOverview.targetListByType.flatMap((group) => {
          if (!group || typeof group !== 'object' || !Array.isArray((group as { items?: unknown }).items)) return []
          return (group as { items: unknown[] }).items
        })
      : [],
    totalRelations,
  ).reduce<HQSummaryMetrics['targetList']>((acc, item) => {
    const existing = acc.find((entry) => entry.name === item.name)
    if (existing) {
      existing.count += item.count
      existing.ratio = totalRelations > 0 ? Math.min(1, existing.count / totalRelations) : 0
    } else {
      acc.push({ ...item })
    }
    return acc
  }, [])
  const overviewTargetPanel = buildTargetPanelData(overviewTargetList, totalRelations)
  const overviewQualityLevel = regionRows.length ? sumQualityLevel(regionRows) : { ...EMPTY_QUALITY_LEVEL }
  const overviewQualityRegion = regionRows.length ? sumQualityRegion(regionRows) : { ...EMPTY_QUALITY_REGION }
  const overviewQualityType = regionRows.length ? sumQualityType(regionRows) : { ...EMPTY_QUALITY_TYPE }
  const overviewMaintenanceRate = regionRows.length ? regionRows.reduce((sum, item) => sum + item.maintenanceRate, 0) / regionRows.length : 0
  const overviewUpdateRate = Math.max(0, overviewMaintenanceRate - 0.08)
  const overviewTargetMaintenanceRate = Math.min(1, overviewMaintenanceRate + 0.04)
  const overviewTargetUpdateRate = Math.min(1, overviewUpdateRate + 0.04)
  const overviewSummary = coerceSummaryMetrics({
    totalRelations,
    totalTargetCategories: overviewTargetPanel.totalTargetCategories,
    coveredTargetCategories: overviewTargetPanel.metCount,
    targetCoverageRate: overviewTargetPanel.overallCoverageRate,
    maintenanceRate: overviewMaintenanceRate,
    updateRate: overviewUpdateRate,
    targetMaintenanceRate: overviewTargetMaintenanceRate,
    targetUpdateRate: overviewTargetUpdateRate,
    qualityLevel: overviewQualityLevel,
    qualityRegion: overviewQualityRegion,
    qualityType: overviewQualityType,
    targetList: overviewTargetList,
    targetPanel: overviewTargetPanel,
  })
  const hqRatio = totalRelations > 0 ? Math.min(1, hqTotalRelations / totalRelations) : 0
  const hqTargetList = overviewSummary.targetList.map((item) => {
    const count = Math.round(item.count * hqRatio)
    return {
      ...item,
      count,
      ratio: hqTotalRelations > 0 ? Math.min(1, count / hqTotalRelations) : 0,
    }
  })
  const hqTargetPanel = buildTargetPanelData(hqTargetList, hqTotalRelations)
  const hqSummary = coerceSummaryMetrics({
    totalRelations: hqTotalRelations,
    totalTargetCategories: hqTargetPanel.totalTargetCategories,
    coveredTargetCategories: hqTargetPanel.metCount,
    targetCoverageRate: hqTargetPanel.overallCoverageRate,
    maintenanceRate: Math.min(1, overviewSummary.maintenanceRate + 0.03),
    updateRate: Math.min(1, overviewSummary.updateRate + 0.03),
    targetMaintenanceRate: Math.min(1, overviewSummary.targetMaintenanceRate + 0.03),
    targetUpdateRate: Math.min(1, overviewSummary.targetUpdateRate + 0.03),
    qualityLevel: scaleQualityLevel(overviewSummary.qualityLevel, hqRatio),
    qualityRegion: scaleQualityRegion(overviewSummary.qualityRegion, hqRatio),
    qualityType: scaleQualityType(overviewSummary.qualityType, hqRatio),
    targetList: hqTargetList,
    targetPanel: hqTargetPanel,
  })
  const currentQuarterLabel = getCurrentQuarterMeta().label

  return {
    currentQuarterLabel,
    lastUpdatedAt: null,
    overview: {
      ...overviewSummary,
      aiContext: buildFallbackAiContext(overviewSummary, currentQuarterLabel, regionRows),
    },
    hqRelations: hqSummary,
    regions: regionRows,
    geoCoverage: coerceGeoCoverage(input.geoCoverage, regionRows, overviewSummary.totalRelations),
    announcements: coerceAnnouncements(input.announcements),
    anomalyCounts: { employee: 0, info: 0 },
    metadata: {
      totalRegions: regionRows.length,
      totalActiveTargets: overviewSummary.totalTargetCategories,
    },
    maintenance: {
      overview: createMaintenanceSeries(createMetricsWindow(overviewSummary, currentQuarterLabel)),
      hqRelations: createMaintenanceSeries(createMetricsWindow(hqSummary, currentQuarterLabel)),
    },
  }
}

function coerceGeoCoverage(
  raw: unknown,
  regions: HQRegionComparisonStat[],
  totalRelations: number,
): HQGeoCoverage {
  if (raw && typeof raw === 'object') {
    const g = raw as Record<string, unknown>
    return {
      regionCount: Math.max(0, Math.round(toFiniteNumber(g.regionCount))),
      stateCount: Math.max(0, Math.round(toFiniteNumber(g.stateCount))),
      cityCount: Math.max(0, Math.round(toFiniteNumber(g.cityCount))),
      totalRelations: Math.max(0, Math.round(toFiniteNumber(g.totalRelations, totalRelations))),
      previous: g.previous && typeof g.previous === 'object' ? g.previous as HQGeoCoverage['previous'] : undefined,
    }
  }
  // Fallback: without server fields (mock / old data), derive states/cities from each region's topCities
  const cityNames = regions.flatMap((region) => (region.topCities || []).map((city) => city.name))
  const coverage = summarizeCityStateCoverage(cityNames)
  const regionCount = regions.filter(
    (region) => region.totalRelations > 0 && region.name !== 'HQ' && region.name !== 'Unassigned',
  ).length
  return {
    regionCount,
    stateCount: coverage.states.length,
    cityCount: coverage.cities.length,
    totalRelations,
  }
}

export function normalizeHQDashboardData(input: unknown): HQDashboardData | null {
  if (!input || typeof input !== 'object') return null
  const source = input as Record<string, unknown>

  if ('regionData' in source) {
    return normalizeLegacyHQDashboardData(source)
  }

  const currentQuarterLabel = typeof source.currentQuarterLabel === 'string' ? source.currentQuarterLabel : getCurrentQuarterMeta().label
  const regions = Array.isArray(source.regions) ? source.regions.map(coerceRegionStat).filter((item): item is HQRegionComparisonStat => Boolean(item)) : []
  const overviewSummary = coerceSummaryMetrics(source.overview)
  const hqSummary = coerceSummaryMetrics(source.hqRelations)
  const overviewSource = source.overview && typeof source.overview === 'object' ? source.overview as Record<string, unknown> : {}

  return {
    currentQuarterLabel,
    lastUpdatedAt: typeof source.lastUpdatedAt === 'string' ? source.lastUpdatedAt : null,
    overview: {
      ...overviewSummary,
      aiContext: overviewSource.aiContext && typeof overviewSource.aiContext === 'object'
        ? overviewSource.aiContext as HQDashboardData['overview']['aiContext']
        : buildFallbackAiContext(overviewSummary, currentQuarterLabel, regions),
    },
    hqRelations: hqSummary,
    regions,
    geoCoverage: coerceGeoCoverage(source.geoCoverage, regions, overviewSummary.totalRelations),
    announcements: coerceAnnouncements(source.announcements),
    metadata: {
      totalRegions: source.metadata && typeof source.metadata === 'object'
        ? Math.max(regions.length, Math.round(toFiniteNumber((source.metadata as { totalRegions?: unknown }).totalRegions, regions.length)))
        : regions.length,
      totalActiveTargets: source.metadata && typeof source.metadata === 'object'
        ? Math.max(overviewSummary.totalTargetCategories, Math.round(toFiniteNumber((source.metadata as { totalActiveTargets?: unknown }).totalActiveTargets, overviewSummary.totalTargetCategories)))
        : overviewSummary.totalTargetCategories,
    },
    anomalyCounts: source.anomalyCounts && typeof source.anomalyCounts === 'object'
      ? { employee: toFiniteNumber((source.anomalyCounts as any).employee), info: toFiniteNumber((source.anomalyCounts as any).info) }
      : { employee: 0, info: 0 },
    maintenance: {
      overview: ensureMaintenanceSeries(source.maintenance && typeof source.maintenance === 'object' ? (source.maintenance as { overview?: unknown }).overview : undefined, overviewSummary, currentQuarterLabel),
      hqRelations: ensureMaintenanceSeries(source.maintenance && typeof source.maintenance === 'object' ? (source.maintenance as { hqRelations?: unknown }).hqRelations : undefined, hqSummary, currentQuarterLabel),
    },
  }
}

function formatRate(rate: number) {
  return `${(rate * 100).toFixed(1)}%`
}

function formatDateTime(value?: string | null) {
  if (!value) return '--'
  return new Date(value).toLocaleString('en-US')
}

function rateColor(rate: number) {
  if (rate >= 0.8) return 'var(--success)'
  if (rate >= 0.6) return 'var(--warning)'
  return 'var(--error)'
}

function toneFromRate(rate: number): SummaryTone {
  if (rate >= 0.8) return 'success'
  if (rate >= 0.6) return 'warning'
  return 'error'
}

function resolveInsightTone(value: string) {
  if (value === 'Not Scorable') return SUMMARY_TONES.info
  if (value === 'Low Risk' || value === 'Healthy' || value === 'High' || value === 'Complete') return SUMMARY_TONES.success
  if (value === 'High Risk' || value === 'Low' || value === 'Incomplete') return SUMMARY_TONES.error
  if (value === 'Medium Risk' || value === 'Medium Risk' || value === 'Medium' || value === 'Mostly Complete' || value === 'Largely Complete') return SUMMARY_TONES.warning
  return SUMMARY_TONES.info
}

function splitInsightDisplayText(text: string) {
  const parts = text
    .split(/;\s*/)
    .map(segment => segment.trim())
    .filter(Boolean)

  return {
    title: parts[0] || text,
    description: parts.slice(1).join('; '),
  }
}

function splitSummaryLines(text: string) {
  const lines = text
    .split(/(?<=[.!?])\s+/)
    .map(line => line.trim())
    .filter(Boolean)

  if (lines.length > 3) return [lines[0], lines[1], lines.slice(2).join('')]
  if (lines.length > 0) return lines
  return [text]
}

function formatAiInsightMessage(message: string) {
  if (!message) return ''
  if (/critical\[\d+\]|potential\[\d+\]|strengths\[\d+\]|actions\[\d+\]|slot/.test(message)) {
    return 'AI note: some analysis failed business checks; the system kept the safer rule-based conclusion.'
  }
  if (message.includes('Rule-based')) {
    return 'AI note: a few conclusions were filled in by system rules; verify them against what you see on the ground.'
  }
  return message
}

function StatusChip({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone: { color: string; soft: string }
}) {
  return (
    <div
      className="flex min-h-[38px] items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.035] px-3.5 py-2 text-[11px] font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
    >
      <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
        <CheckCircle size={12} style={{ color: tone.color }} weight="fill" />
        {label}
      </span>
      <span className="whitespace-nowrap" style={{ color: tone.color }}>
        {value}
      </span>
    </div>
  )
}

function ProblemCard({
  title,
  color,
  bg,
  border,
  icon: Icon,
  items,
  emptyText,
}: {
  title: string
  color: string
  bg: string
  border: string
  icon: LucideIcon
  items: Array<{ key: string; text: string }>
  emptyText: string
}) {
  return (
    <div
      className="panel-muted group relative overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:bg-white/[0.055]"
      style={{ borderColor: border, background: `linear-gradient(180deg, ${bg} 0%, rgba(255,255,255,0.015) 100%)` }}
    >
      <div
        style={{
          position: 'absolute',
          inset: '0 auto auto 0',
          width: '100%',
          height: 3,
          background: `linear-gradient(90deg, ${color} 0%, transparent 75%)`,
          opacity: 0.85,
        }}
      />
      <div className="mb-5 flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04]">
          <Icon size={16} style={{ color }} weight="fill" />
        </div>
        <div className="text-[13px] font-extrabold tracking-wide" style={{ color }}>
          {title}
        </div>
      </div>
      <div className="flex flex-col gap-4">
        {items.length > 0 ? items.map((item) => {
          const parts = splitInsightDisplayText(item.text)

          return (
            <div key={item.key} className="border-t border-white/[0.055] pt-3 first:border-t-0 first:pt-0">
              <div className="mb-1.5 text-[13px] font-extrabold leading-relaxed text-white">
                {parts.title}
              </div>
              {parts.description ? (
                <div className="text-[12px] leading-6 text-[var(--text-secondary)]">
                  {parts.description}
                </div>
              ) : null}
            </div>
          )
        }) : (
          <div className="text-[12px] leading-6 text-[var(--text-secondary)]">{emptyText}</div>
        )}
      </div>
    </div>
  )
}

function ActionCard({
  item,
  index,
}: {
  item: { key: string; text: string }
  index: number
}) {
  const parts = splitInsightDisplayText(item.text)

  return (
    <div className="panel-muted group relative min-w-[320px] flex-1 overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:bg-white/[0.055]">
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: 3,
          background: 'linear-gradient(90deg, rgba(54, 124, 247, 0.85) 0%, rgba(129, 140, 248, 0.55) 42%, transparent 100%)',
        }}
      />
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="text-[13px] font-extrabold leading-relaxed text-white">{parts.title}</div>
        <span className="shrink-0 rounded-full bg-brand-500/10 px-2.5 py-1 text-[10px] font-extrabold text-brand-400">
          P{index + 1}
        </span>
      </div>
      {parts.description ? (
        <div className="text-[12px] leading-6 text-[var(--text-secondary)]">{parts.description}</div>
      ) : null}
    </div>
  )
}

function FancyNumber({ value, fallbackColor }: { value: string; fallbackColor?: string }) {
  const match = value.match(/^([+-]?[\d,]+)(?:\.(\d+))?(%?)$/)

  // Roll the integer part into place (decimals and the % suffix stay as is). The hook must be called unconditionally,
  // so it sits before the early return below.
  const rawInt = match ? Number(match[1].replace(/[+,]/g, '')) : 0
  const animatedInt = useCountUp(rawInt, Boolean(match) && Number.isFinite(rawInt))

  if (!match) return <span style={{ color: fallbackColor }}>{value}</span>

  const [, intPart, decPart, suffix] = match
  // Keep thousands separators and the plus sign as given: return the same format the caller passed in
  const signPrefix = intPart.startsWith('+') ? '+' : ''
  const rounded = Math.round(animatedInt)
  const intDisplay = signPrefix + (intPart.includes(',')
    ? rounded.toLocaleString('en-US')
    : String(rounded))

  return (
    <span style={{ color: fallbackColor, display: 'inline-flex', alignItems: 'baseline' }}>
      <span>{intDisplay}</span>
      {decPart && <span style={{ opacity: 0.55, fontSize: '0.82em' }}>.{decPart}</span>}
      {suffix && <span style={{ opacity: 0.45, fontSize: '0.65em', marginLeft: 2 }}>{suffix}</span>}
    </span>
  )
}

function TabButton({
  active,
  icon: Icon,
  label,
  badge,
  disabled = false,
  disabledHint,
  iconOnly,
  onClick,
}: {
  active: boolean
  icon: LucideIcon
  label: string
  badge?: number
  disabled?: boolean
  disabledHint?: string
  iconOnly?: boolean
  onClick: () => void
}) {
  const button = (
    <button
      type="button"
      className={`dashboard-tab ${active && !disabled ? 'dashboard-tab--active' : ''}${iconOnly ? ' dashboard-tab--icon' : ''}`}
      role="tab"
      aria-selected={active && !disabled}
      aria-label={iconOnly ? label : undefined}
      title={iconOnly && !disabled ? label : undefined}
      disabled={disabled}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
    >
      <Icon className="h-4 w-4" />
      {iconOnly ? null : <span>{label}</span>}
      {!disabled && badge && badge > 0 ? (
        <span
          style={{
            width: 10,
            height: 10,
            padding: 0,
            borderRadius: 999,
            background: '#38bdf8',
            color: 'transparent',
            border: 0,
            fontSize: 0,
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontVariantNumeric: 'tabular-nums',
            boxShadow: '0 0 4px rgba(56, 189, 248, 0.9), 0 0 10px rgba(14, 165, 233, 0.55)',
          }}
        >
        </span>
      ) : null}
    </button>
  )

  // disabled button does not fire mouse events, so the title must be on the outer span to show
  return disabled && disabledHint
    ? <span title={disabledHint} style={{ display: 'inline-flex' }}>{button}</span>
    : button
}

function DraftsModal({
  onClose,
  onEdit,
}: {
  onClose: () => void
  onEdit: (announcement: HQDashboardData['announcements'][number]) => void
}) {
  const [drafts, setDrafts] = useState<HQDashboardData['announcements'][number][] | null>(null)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const [loading, setLoading] = useState(true)

  const fetchDrafts = () => {
    setLoading(true)
    fetch('/api/announcements?status=draft')
      .then(res => res.json())
      .then(data => {
        setDrafts(Array.isArray(data) ? data : [])
      })
      .catch(() => {
        setDrafts([])
        setToast({ message: 'Couldn’t load drafts', type: 'error' })
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchDrafts()
  }, [])

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this draft?')) return
    try {
      const res = await fetch(`/api/announcements?id=${id}`, { method: 'DELETE' })
      if (res.ok) {
        fetchDrafts()
      }
    } catch (err) {
      setToast({ message: 'Couldn’t delete', type: 'error' })
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      <div 
        className="modal-content create-record-modal" 
        style={{ width: 720, maxWidth: '96vw', maxHeight: '80vh' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="create-record-modal__header">
          <div>
            <div className="create-record-modal__eyebrow">Drafts</div>
            <h2 className="create-record-modal__title">Saved announcement drafts</h2>
          </div>
          <button type="button" className="create-record-modal__close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="create-record-modal__content" style={{ display: 'block', padding: '12px 24px 24px' }}>
          {loading ? (
            <div style={{ padding: '40px 0', textAlign: 'center' }}>
              <RefreshCw className="h-5 w-5 animate-spin" style={{ margin: '0 auto', color: 'var(--text-dim)' }} />
            </div>
          ) : drafts && drafts.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {drafts.map(item => (
                <div 
                  key={item.id} 
                  className="panel-muted" 
                  style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#fff', marginBottom: 4 }}>{item.title || '(Untitled)'}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                      Saved {formatDateTime(item.createdAt)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button type="button" className="btn btn-sm btn-secondary" onClick={() => onEdit(item)}>Edit</button>
                    <button type="button" className="btn btn-sm btn-secondary" style={{ color: 'var(--error)' }} onClick={() => handleDelete(item.id)}>Delete</button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ padding: '60px 0', textAlign: 'center', color: 'var(--text-dim)', fontSize: 13 }}>
              No drafts yet
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function CreateAnnouncementModal({
  editingAnnouncement,
  onClose,
  onSuccess,
}: {
  editingAnnouncement?: HQDashboardData['announcements'][number]
  onClose: () => void
  onSuccess: () => void
}) {
  const [title, setTitle] = useState(editingAnnouncement?.title || '')
  const [content, setContent] = useState(editingAnnouncement?.content || '')
  const [priority, setPriority] = useState<'normal' | 'high' | 'urgent'>( (editingAnnouncement?.priority as any) || 'normal')
  const [isPinned, setIsPinned] = useState(Boolean((editingAnnouncement as any)?.isPinned))
  const [selectedRegion, setSelectedRegion] = useState<string[]>(
    editingAnnouncement?.targetRegion ? editingAnnouncement.targetRegion.split(',').filter(Boolean) : []
  )
  const [byRegion, setByRegion] = useState(Boolean(editingAnnouncement?.targetRegion))
  const [isScheduled, setIsScheduled] = useState(editingAnnouncement?.status === 'scheduled')
  const [scheduledAt, setScheduledAt] = useState(
    editingAnnouncement?.scheduledAt ? new Date(editingAnnouncement.scheduledAt).toISOString().slice(0, 16) : ''
  )
  const [submitting, setSubmitting] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  
  const [mentionSearch, setMentionSearch] = useState('')
  const [mentionList, setMentionList] = useState<any[]>([])
  const [showMentionList, setShowMentionList] = useState(false)
  const [mentionPos, setMentionPos] = useState({ top: 0, left: 0 })
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (mentionSearch.length > 0) {
      fetch(`/api/users?keyword=${encodeURIComponent(mentionSearch)}`)
        .then(res => res.json())
        .then(data => setMentionList(Array.isArray(data) ? data : []))
    } else {
      setMentionList([])
    }
  }, [mentionSearch])

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    const pos = e.target.selectionStart
    setContent(val)

    const lastAt = val.lastIndexOf('@', pos - 1)
    if (lastAt !== -1 && !val.slice(lastAt, pos).includes(' ')) {
      const query = val.slice(lastAt + 1, pos)
      setMentionSearch(query)
      setShowMentionList(true)
      
      const lines = val.slice(0, pos).split('\n')
      setMentionPos({ 
        top: 24 + lines.length * 20, 
        left: 24 + (lines[lines.length - 1].length * 7) % 300 
      }) 
    } else {
      setShowMentionList(false)
    }
  }

  const insertMention = (user: any) => {
    const pos = textareaRef.current?.selectionStart || 0
    const lastAt = content.lastIndexOf('@', pos - 1)
    const nextContent = content.slice(0, lastAt) + `@${user.displayName} ` + content.slice(pos)
    setContent(nextContent)
    setShowMentionList(false)
    textareaRef.current?.focus()
  }

  const toggleRegion = (name: string) => {
    setSelectedRegion(prev => (prev.includes(name) ? prev.filter(n => n !== name) : [...prev.filter(n => n !== 'Everyone'), name]))
  }

  const handleSubmit = async (finalStatus: 'published' | 'draft' | 'scheduled') => {
    if (!title || !content) {
      setToast({ message: 'Enter a title and content', type: 'error' })
      return
    }
    if (byRegion && selectedRegion.length === 0 && finalStatus !== 'draft') {
      setToast({ message: 'Pick at least one region, or send to everyone', type: 'error' })
      return
    }
    if (finalStatus === 'scheduled' && !scheduledAt) {
      setToast({ message: 'Choose when to send', type: 'error' })
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch('/api/announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingAnnouncement?.id,
          title,
          content,
          priority,
          isPinned,
          targetRegion: !byRegion || selectedRegion.includes('Everyone') ? '' : selectedRegion.join(','),
          status: finalStatus,
          scheduledAt: finalStatus === 'scheduled' ? scheduledAt : null,
        }),
      })
      if (res.ok) {
        onSuccess()
        onClose()
      } else {
        const error = await res.json()
        setToast({ message: error.error || 'Something went wrong', type: 'error' })
      }
    } catch (err) {
      setToast({ message: 'Network error', type: 'error' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      <div className="modal-content create-record-modal create-record-modal--compact" onClick={e => e.stopPropagation()}>
        <div className="create-record-modal__header">
          <h2 className="create-record-modal__title">{editingAnnouncement ? 'Edit draft' : 'New announcement'}</h2>
          <button type="button" className="create-record-modal__close" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="create-record-modal__content">
          <div className="ann-compose">
            <input
              type="text"
              className="ann-compose__title"
              placeholder="Title"
              aria-label="Title"
              autoFocus
              value={title}
              onChange={e => setTitle(e.target.value)}
            />
            <textarea
              ref={textareaRef}
              className="ann-compose__body"
              rows={6}
              placeholder="Write your announcement… Use @ to mention someone."
              aria-label="Content"
              value={content}
              onChange={handleContentChange}
            />
            {showMentionList && mentionList.length > 0 && (
              <div className="account-menu-surface dropdown-menu-surface" style={{ position: 'absolute', top: mentionPos.top + 36, left: mentionPos.left, zIndex: 20, minWidth: 140 }}>
                {mentionList.map(u => (
                  <div key={u.id} className="dropdown-item account-menu-item" style={{ padding: '8px 12px', cursor: 'pointer', fontSize: 13 }} onClick={() => insertMention(u)}>
                    {u.displayName}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="ann-options">
            <div className="ann-option">
              <span>Audience</span>
              <div className="rel-pick" role="group" aria-label="Audience">
                <button type="button" aria-pressed={!byRegion} onClick={() => setByRegion(false)}>Everyone</button>
                <button type="button" aria-pressed={byRegion} onClick={() => setByRegion(true)}>
                  {byRegion && selectedRegion.length > 0 ? `${selectedRegion.length} region${selectedRegion.length > 1 ? 's' : ''}` : 'Pick regions'}
                </button>
              </div>
            </div>
            {byRegion && (
              <div className="rel-focus-box io-reveal">
                {REGION_OPTIONS.map(name => (
                  <button key={name} type="button" aria-pressed={selectedRegion.includes(name)} onClick={() => toggleRegion(name)}>{name}</button>
                ))}
              </div>
            )}
            <div className="ann-option">
              <span>Priority</span>
              <div className="rel-pick" role="group" aria-label="Priority">
                {([['normal', 'Normal'], ['high', 'Important'], ['urgent', 'Urgent']] as const).map(([val, label]) => (
                  <button key={val} type="button" aria-pressed={priority === val} onClick={() => setPriority(val)}>{label}</button>
                ))}
              </div>
            </div>
            <label className="ann-option">
              <span>Pin to top</span>
              <input type="checkbox" className="ann-switch" checked={isPinned} onChange={e => setIsPinned(e.target.checked)} />
            </label>
            <label className="ann-option">
              <span>Schedule for later</span>
              <input type="checkbox" className="ann-switch" checked={isScheduled} onChange={e => setIsScheduled(e.target.checked)} />
            </label>
            {isScheduled && (
              <input
                type="datetime-local"
                className="form-input io-reveal"
                aria-label="Send time"
                style={{ colorScheme: 'dark' }}
                value={scheduledAt}
                onChange={e => setScheduledAt(e.target.value)}
              />
            )}
          </div>
        </div>

        <div className="create-record-actions">
          <button type="button" className="btn btn-secondary create-record-cancel" onClick={() => handleSubmit('draft')} disabled={submitting}>
            Save draft
          </button>
          <button type="button" className="btn btn-secondary create-record-submit-button" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn btn-primary create-record-submit-button"
            onClick={() => handleSubmit(isScheduled ? 'scheduled' : 'published')}
            disabled={submitting || !title.trim() || !content.trim()}
          >
            {submitting ? 'Publishing…' : isScheduled ? 'Schedule' : 'Publish'}
          </button>
        </div>
      </div>
    </div>
  )
}

function MetricTooltipIcon({ label, text }: { label: string; text: string }) {
  const [visible, setVisible] = useState(false)
  const tooltipId = useId()

  return (
    <span
      style={{ display: 'inline-flex', alignItems: 'center' }}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
    >
      <button
        type="button"
        aria-label={`How ${label} is calculated`}
        aria-describedby={visible ? tooltipId : undefined}
        aria-expanded={visible}
        onClick={() => setVisible(true)}
        onFocus={() => setVisible(true)}
        onBlur={() => setVisible(false)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 16,
          height: 16,
          padding: 0,
          borderRadius: '50%',
          background: 'rgba(54,124,247,0.18)',
          color: '#8bb7ff',
          cursor: 'help',
          border: '1px solid rgba(54,124,247,0.30)',
        }}
      >
        <Question size={10} weight="bold" aria-hidden="true" />
      </button>

      {visible ? (
        <span
          id={tooltipId}
          role="tooltip"
          style={{
            position: 'absolute',
            top: 72,
            left: 20,
            right: 20,
            zIndex: 2,
            padding: '8px 10px',
            borderRadius: 8,
            background: 'rgba(17,25,40,0.97)',
            border: '1px solid rgba(54,124,247,0.30)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
            fontSize: 11,
            fontWeight: 500,
            color: 'rgba(210,220,235,0.92)',
            lineHeight: 1.6,
            pointerEvents: 'none',
            whiteSpace: 'normal',
          }}
        >
          {text}
        </span>
      ) : null}
    </span>
  )
}

export function AIInsightPanel({
  aiInsight,
  aiInsightMeta,
  aiInsightError,
  aiRegenerating,
  onRegenerate,
  layout = 'stack',
}: {
  aiInsight: AiInsightResponse['data'] | null
  aiInsightMeta: AiInsightResponse['meta'] | null
  aiInsightError: string | null
  aiRegenerating: boolean
  onRegenerate: () => void
  layout?: 'stack' | 'page'
}) {
  const aiSummary = aiInsight?.summary || null
  const aiScoreText = typeof aiSummary?.healthScore === 'number' ? aiSummary.healthScore : '--'
  const aiCritical = aiInsight?.critical || []
  const aiPotential = aiInsight?.potential || []
  const aiStrengths = aiInsight?.strengths || []
  const aiActions = aiInsight?.actions || []
  const aiPanelMessage = aiInsightError || formatAiInsightMessage(aiInsightMeta?.warnings[0] || '')
  const aiRiskTone = resolveInsightTone(aiSummary?.riskLabel || '')
  const aiCardItems = [
    {
      label: 'Relationship Stability',
      value: aiSummary?.stabilityLabel || '--',
      tone: resolveInsightTone(aiSummary?.stabilityLabel || ''),
    },
    {
      label: 'Resource Completeness',
      value: aiSummary?.completenessLabel || '--',
      tone: resolveInsightTone(aiSummary?.completenessLabel || ''),
    },
    {
      label: 'Execution Quality',
      value: aiSummary?.executionLabel || '--',
      tone: resolveInsightTone(aiSummary?.executionLabel || ''),
    },
    {
      label: 'Overall Rating',
      value: aiSummary?.riskLabel || '--',
      tone: aiRiskTone,
    },
  ]
  const aiRealtimeLabel = aiRegenerating
    ? 'AI generating'
    : aiInsightMeta?.fallback
      ? 'Rule-based fallback active'
      : aiInsight
        ? 'Generated from live data'
        : 'Not generated'
  const aiEmptyText = aiRegenerating
    ? 'Generating analysis from all current HQ data...'
    : aiInsightError || 'No AI analysis yet'
  const isPageLayout = layout === 'page'
  const summaryLines = splitSummaryLines(aiSummary?.overallStatus || 'Waiting to assess overall status from the current HQ dashboard data.')
  const panelClassName = isPageLayout
    ? 'dashboard-panel relative overflow-hidden p-6'
    : 'dashboard-panel relative overflow-hidden p-5'
  const regenerateButton = (
    <button
      type="button"
      onClick={onRegenerate}
      disabled={aiRegenerating}
      className={`inline-flex h-9 min-w-[108px] items-center justify-center gap-1.5 rounded-full border px-3.5 text-[11px] font-bold transition ${
        aiRegenerating
          ? 'cursor-default border-white/15 bg-gradient-to-r from-teal-400 to-sky-400 text-white'
          : 'border-white/10 bg-white/[0.04] text-[var(--text-primary)] hover:bg-white/[0.08]'
      }`}
    >
      <RefreshCw size={12} style={{ animation: aiRegenerating ? 'spin 1.6s linear infinite' : undefined }} />
      {aiRegenerating ? 'AI generating...' : 'AI Regenerate'}
    </button>
  )

  if (isPageLayout) {
    return (
      <>
        <section className="dashboard-panel panel-section">
          <SectionHeader title="Overall Assessment" border={false} emphasis="section" action={regenerateButton} />

          <div className="ai-insight-summary-grid">
            <div className="ai-insight-health-grid">
              <div className="panel-muted ai-insight-score-card">
                <div className="ai-insight-score-glow" />
                <div className="ai-insight-score-head">
                  <div className="ai-insight-icon-box">
                    <Pulse size={18} />
                  </div>
                  <div className="ai-insight-card-title">Overall Relationship Health</div>
                </div>
                <div className="ai-insight-score-value" style={{ color: aiRiskTone.color }}>
                  {aiScoreText}
                  <span>/100</span>
                </div>
                <div className="ai-insight-risk-pill" style={{ color: aiRiskTone.color }}>
                  <CaretUp size={12} weight="fill" />
                  {aiSummary?.riskLabel || 'Not generated'}
                </div>
              </div>

              <div className="panel-muted ai-insight-status-stack">
                {aiCardItems.map((item) => (
                  <StatusChip key={item.label} label={item.label} value={item.value} tone={item.tone} />
                ))}
              </div>
            </div>

            <div className="panel-muted ai-insight-summary-card">
              <div className="ai-insight-summary-card__title">
                <div className="ai-insight-summary-card__bar" />
                Overall Assessment
              </div>
              <div className="ai-insight-summary-copy">
                {summaryLines.map((line, index) => (
                  <div key={`${line}-${index}`}>{line}</div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="dashboard-panel panel-section">
          <SectionHeader title="Issues & Strengths" border={false} emphasis="section" />
          <div className="ai-insight-problem-grid">
            {[
              { title: 'Critical Issues', color: 'var(--error)', bg: 'rgba(255, 255, 255, 0.026)', border: 'rgba(255, 255, 255, 0.06)', icon: ShieldAlert, items: aiCritical },
              { title: 'Potential Issues', color: 'var(--warning)', bg: 'rgba(255, 255, 255, 0.026)', border: 'rgba(255, 255, 255, 0.06)', icon: AlertTriangle, items: aiPotential },
              { title: 'Strengths', color: 'var(--success)', bg: 'rgba(255, 255, 255, 0.026)', border: 'rgba(255, 255, 255, 0.06)', icon: Trophy, items: aiStrengths },
            ].map((section) => (
              <ProblemCard
                key={section.title}
                title={section.title}
                color={section.color}
                bg={section.bg}
                border={section.border}
                icon={section.icon}
                items={section.items}
                emptyText={aiEmptyText}
              />
            ))}
          </div>
        </section>

        <section className="dashboard-panel panel-section">
          <SectionHeader
            title="Recommended Actions"
            border={false}
            emphasis="section"
            action={<div style={{ fontSize: 11, color: 'var(--text-dim)', fontWeight: 700 }}>{aiRealtimeLabel}</div>}
          />
          <div className="ai-insight-actions">
            {aiActions.length > 0 ? aiActions.map((item, index) => (
              <ActionCard key={item.key} item={item} index={index} />
            )) : (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>{aiEmptyText}</div>
            )}
          </div>
        </section>

        {aiPanelMessage && (
          <section className="dashboard-panel panel-section">
            <div
              className={`rounded-xl border px-3 py-2 text-[11px] ${
                aiInsightError
                  ? 'border-red-400/20 bg-red-400/[0.08] text-[var(--error)]'
                  : 'border-sky-400/20 bg-sky-400/[0.08] text-[var(--text-secondary)]'
              }`}
            >
              {aiPanelMessage}
            </div>
          </section>
        )}
      </>
    )
  }

  return (
    <div className={panelClassName}>
      <div className="pointer-events-none absolute -right-28 -top-28 h-80 w-80 rounded-full bg-brand-500/[0.045] blur-3xl" />

      <div className="relative mb-5 flex justify-end">
        {regenerateButton}
      </div>

      <div className="relative flex flex-col gap-8">
        {aiPanelMessage && (
          <div
            className={`rounded-xl border px-3 py-2 text-[11px] ${
              aiInsightError
                ? 'border-red-400/20 bg-red-400/[0.08] text-[var(--error)]'
                : 'border-sky-400/20 bg-sky-400/[0.08] text-[var(--text-secondary)]'
            }`}
          >
            {aiPanelMessage}
          </div>
        )}

        <div className="grid gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.045)] lg:grid-cols-[220px_minmax(0,1fr)_340px]">
          <div className="relative overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.035] p-5">
            <div className="relative text-[11px] font-bold text-[var(--text-dim)]">Overall Relationship Health</div>
            <div className="relative mt-3 flex items-end gap-2">
              <span className="text-4xl font-black leading-none tracking-normal" style={{ color: aiRiskTone.color }}>
                {aiScoreText}
              </span>
              <span className="pb-1 text-sm font-bold text-[var(--text-dim)]">/100</span>
            </div>
            <div className="relative mt-4 inline-flex items-center gap-1 rounded-full border border-white/[0.06] px-3 py-1 text-[10px] font-extrabold" style={{ color: aiRiskTone.color, background: 'rgba(255,255,255,0.035)' }}>
              <CaretUp size={12} weight="fill" />
              {aiSummary?.riskLabel || 'Not generated'}
            </div>
          </div>

          <div className="flex min-h-[148px] flex-col justify-center rounded-xl border border-white/[0.06] bg-white/[0.025] p-5">
            <div className="mb-3 flex items-center gap-2 text-[12px] font-extrabold text-sky-300">
              <Pulse size={14} weight="fill" />
              <span>Overall Assessment</span>
            </div>
            <div className="space-y-2 text-[15px] font-bold leading-7 text-white">
              {summaryLines.map((line, index) => (
                <div key={`${line}-${index}`}>{line}</div>
              ))}
            </div>
          </div>

          <div className="grid content-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.025] p-4 sm:grid-cols-2 lg:grid-cols-1">
            {aiCardItems.map((item) => (
              <StatusChip key={item.label} label={item.label} value={item.value} tone={item.tone} />
            ))}
          </div>
        </div>

        <div className={isPageLayout ? 'grid gap-5 lg:grid-cols-3' : 'grid gap-4'}>
          {[
            { title: 'Critical Issues', color: 'var(--error)', bg: 'rgba(255, 255, 255, 0.026)', border: 'rgba(255, 255, 255, 0.06)', icon: ShieldAlert, items: aiCritical },
            { title: 'Potential Issues', color: 'var(--warning)', bg: 'rgba(255, 255, 255, 0.026)', border: 'rgba(255, 255, 255, 0.06)', icon: AlertTriangle, items: aiPotential },
            { title: 'Strengths', color: 'var(--success)', bg: 'rgba(255, 255, 255, 0.026)', border: 'rgba(255, 255, 255, 0.06)', icon: Trophy, items: aiStrengths },
          ].map((section) => (
            <ProblemCard
              key={section.title}
              title={section.title}
              color={section.color}
              bg={section.bg}
              border={section.border}
              icon={section.icon}
              items={section.items}
              emptyText={aiEmptyText}
            />
          ))}
        </div>

        <div className="rounded-2xl border border-white/[0.06] bg-white/[0.026] p-5">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[13px] font-extrabold text-brand-400">
              <StrategyIcon size={15} weight="fill" />
              <span>Recommended Actions</span>
            </div>
            <div className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[10px] font-bold text-[var(--text-dim)]">{aiRealtimeLabel}</div>
          </div>

          <div className={isPageLayout ? 'flex gap-4 overflow-x-auto pb-1' : 'grid gap-3'}>
            {aiActions.length > 0 ? aiActions.map((item, index) => (
              <ActionCard key={item.key} item={item} index={index} />
            )) : (
              <div className="text-[12px] leading-6 text-[var(--text-secondary)]">{aiEmptyText}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

interface HQDashboardProps {
  displayName: string
}

function HeroStats({ coverage }: { coverage: HQGeoCoverage }) {
  const { previous } = coverage
  const growth = (current: number, before?: number) => {
    if (before === undefined) return null
    const diff = current - before
    return diff > 0 ? `+${diff.toLocaleString()} this quarter` : 'No change this quarter'
  }
  const items = [
    { label: 'Regions', value: coverage.regionCount, note: null, up: false },
    { label: 'States', value: coverage.stateCount, note: growth(coverage.stateCount, previous?.stateCount), up: coverage.stateCount > (previous?.stateCount ?? Infinity) },
    { label: 'Cities', value: coverage.cityCount, note: growth(coverage.cityCount, previous?.cityCount), up: coverage.cityCount > (previous?.cityCount ?? Infinity) },
    { label: 'Relationships', value: coverage.totalRelations, note: growth(coverage.totalRelations, previous?.totalRelations), up: coverage.totalRelations > (previous?.totalRelations ?? Infinity) },
  ]

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', background: 'var(--surface-2)', border: '1px solid var(--border-default)', borderRadius: 16 }}>
      {items.map((item, index) => (
        <div key={item.label} style={{ padding: '14px 22px', minWidth: 124, borderLeft: index ? '1px solid var(--border-default)' : 'none' }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-dim)' }}>{item.label}</div>
          <div style={{ marginTop: 4, fontSize: 26, fontWeight: 800, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{item.value.toLocaleString()}</div>
          {item.note ? <div style={{ marginTop: 2, fontSize: 11.5, color: item.up ? '#4ade80' : 'var(--text-dim)' }}>{item.note}</div> : null}
        </div>
      ))}
    </div>
  )
}

export default function HQDashboard({ displayName }: HQDashboardProps) {
  const { user } = useAuth()
  const router = useRouter()
  const [data, setData] = useState<HQDashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<HQTabId>('overview')
  const [readAnnouncementIds, setReadAnnouncementIds] = useState<number[]>([])
  const [isCreateAnnouncementOpen, setIsCreateAnnouncementOpen] = useState(false)
  const [editingDraft, setEditingDraft] = useState<HQDashboardData['announcements'][number] | undefined>()
  const [isDraftsOpen, setIsDraftsOpen] = useState(false)
  const [hqAnnouncementView, setHqAnnouncementView] = useState<HQAnnouncementView>('all')
  const [hqDraftAnnouncements, setHqDraftAnnouncements] = useState<HQDashboardData['announcements'][number][]>([])
  const [currentTime, setCurrentTime] = useState(new Date())
  const [aiRegenerating, setAiRegenerating] = useState(false)
  const [aiInsight, setAiInsight] = useState<AiInsightResponse['data'] | null>(null)
  const [aiInsightMeta, setAiInsightMeta] = useState<AiInsightResponse['meta'] | null>(null)
  const [aiInsightError, setAiInsightError] = useState<string | null>(null)
  const [periodControls, setPeriodControls] = useState<Record<PeriodControlKey, PeriodControlState>>({
    overviewMetrics: { mode: 'quarter', quarterIndex: -1 },
    overviewStructure: { mode: 'quarter', quarterIndex: -1 },
    hqMetrics: { mode: 'quarter', quarterIndex: -1 },
    hqStructure: { mode: 'quarter', quarterIndex: -1 },
    regionsComparison: { mode: 'quarter', quarterIndex: -1 },
  })
  const [localRegion, setLocalRegion] = useState(REGION_OPTIONS[0])
  const [mixFocus, setMixFocus] = useState('')
  const [hqFocus, setHqFocus] = useState('')
  const hqInsights = useRelationshipInsights('HQ', hqFocus, activeTab === 'hq')
  const insights = useRelationshipInsights(null, mixFocus)
  const localInsights = useRelationshipInsights(localRegion, '', activeTab === 'local')
  const aiRequestRef = useRef(0)

  useEffect(() => {
    startProgress()
    fetch('/api/dashboard/hq')
      .then(async (response) => {
        if (!response.ok) throw new Error('load_failed')
        return response.json()
      })
      .then((payload) => {
        const normalized = normalizeHQDashboardData(payload)
        if (!normalized) throw new Error('invalid_hq_dashboard_payload')
        setData(normalized)
      })
      .catch(console.error)
      .finally(() => { setLoading(false); doneProgress() })
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 60000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!user?.id) return
    setReadAnnouncementIds(getAnnouncementReadIds(user.id))
    return subscribeAnnouncementReadChange(() => {
      setReadAnnouncementIds(getAnnouncementReadIds(user.id))
    })
  }, [user?.id])

  useEffect(() => {
    if (user?.role !== 'HQ' || activeTab !== 'announcements') return
    fetch('/api/announcements?status=draft')
      .then(res => res.json())
      .then(data => setHqDraftAnnouncements(Array.isArray(data) ? data : []))
      .catch(() => setHqDraftAnnouncements([]))
  }, [activeTab, user?.role, isCreateAnnouncementOpen, isDraftsOpen])

  const loadAiInsight = async (context: HQDashboardData['overview']['aiContext']) => {
    const requestId = aiRequestRef.current + 1
    aiRequestRef.current = requestId
    setAiRegenerating(true)
    setAiInsightError(null)

    try {
      const response = await fetch('/api/ai/insight', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: context,
          regenerateAt: new Date().toISOString(),
        }),
      })

      const payload = (await response.json().catch(() => null)) as AiInsightResponse | { error?: string } | null
      if (requestId !== aiRequestRef.current) return

      if (!response.ok || !payload || !('success' in payload) || !payload.success) {
        throw new Error((payload && 'error' in payload && payload.error) || 'Couldn’t load AI insights')
      }

      setAiInsight(payload.data)
      setAiInsightMeta(payload.meta)
      writeAiInsightCache(getAiInsightContextCacheKey(`u${user?.id || 'anon'}:hq:all`, context), payload)
    } catch (error) {
      if (requestId !== aiRequestRef.current) return
      setAiInsightError(error instanceof Error ? error.message : 'AI insights failed to load')
    } finally {
      if (requestId === aiRequestRef.current) setAiRegenerating(false)
    }
  }

  useEffect(() => {
    if (!data?.overview.aiContext) {
      setAiInsight(null)
      setAiInsightMeta(null)
      setAiInsightError(null)
      return
    }

    const cache = readAiInsightCache(getAiInsightContextCacheKey(`u${user?.id || 'anon'}:hq:all`, data.overview.aiContext))
    setAiInsight(cache?.data || null)
    setAiInsightMeta(cache?.meta || null)
    setAiInsightError(null)
  }, [data?.overview.aiContext])

  useEffect(() => {
    if (!data) return
    const overviewLatest = Math.max(data.maintenance.overview.quarterSeries.length - 1, 0)
    const hqLatest = Math.max(data.maintenance.hqRelations.quarterSeries.length - 1, 0)
    setPeriodControls(current => ({
      ...current,
      overviewMetrics: { ...current.overviewMetrics, quarterIndex: overviewLatest },
      overviewStructure: { ...current.overviewStructure, quarterIndex: overviewLatest },
      hqMetrics: { ...current.hqMetrics, quarterIndex: hqLatest },
      hqStructure: { ...current.hqStructure, quarterIndex: hqLatest },
      regionsComparison: { ...current.regionsComparison, quarterIndex: overviewLatest },
    }))
  }, [data])



  if (loading) {
    return (
      <div className="dashboard-shell dashboard-loading-shell">
        <div className="io-logo-loading-center">
          <OrbitLogoLoader />
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-secondary)' }}>
        Couldn’t load data
      </div>
    )
  }

  const hour = currentTime.getHours()
  const greeting = hour < 6 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 14 ? 'Good afternoon' : hour < 18 ? 'Good afternoon' : hour < 22 ? 'Good evening' : 'Good evening'
  const todayStr = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(currentTime)

  const handleAiRegenerate = () => {
    if (aiRegenerating || !data.overview.aiContext) return
    void loadAiInsight(data.overview.aiContext)
  }

  const getClampedQuarterIndex = (
    series: HQDashboardData['maintenance']['overview'],
    index: number,
  ) => {
    const latestQuarterIndex = Math.max(series.quarterSeries.length - 1, 0)
    return index < 0 ? latestQuarterIndex : Math.min(index, latestQuarterIndex)
  }

  const getSectionMetrics = (
    series: HQDashboardData['maintenance']['overview'],
    _mode: PeriodMode,
    index: number,
  ) => {
    const quarterSeries = series.quarterSeries
    const latestQuarterIndex = Math.max(quarterSeries.length - 1, 0)
    const clampedIndex = getClampedQuarterIndex(series, index)
    const current = quarterSeries[clampedIndex]
    const previous = clampedIndex > 0 ? quarterSeries[clampedIndex - 1] : undefined

    return { current, previous, clampedIndex, latestQuarterIndex }
  }


  const hqSentAnnouncements = data.announcements.filter(item => item.status !== 'draft')
  const hqAllAnnouncements = [...hqSentAnnouncements, ...hqDraftAnnouncements].sort((a, b) => {
    if (Boolean((a as any).isPinned) !== Boolean((b as any).isPinned)) return (a as any).isPinned ? -1 : 1
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  })
  const visibleAnnouncements = user?.role === 'HQ'
    ? hqAnnouncementView === 'sent'
      ? hqSentAnnouncements
      : hqAnnouncementView === 'draft'
        ? hqDraftAnnouncements
        : hqAllAnnouncements
    : data.announcements

  return (
    <div className="dashboard-shell region-black-theme">
      <style>{`
        .region-black-theme {
          --surface-1: rgba(17, 27, 42, 0.22);
          --surface-2: rgba(24, 38, 59, 0.16);
          --surface-3: rgba(42, 66, 101, 0.12);
          --border-default: rgba(255, 255, 255, 0.08);
          --border-strong: rgba(255, 255, 255, 0.14);
          --brand-400: #367CF7;
        }
        /* The outer panel skips backdrop-filter (large-area blur while scrolling smears bright backgrounds into white bands);
           it stays low-opacity so bright backgrounds still show the glass tint; blur is left to the inner .panel-muted */
        .region-black-theme .dashboard-panel {
          background: var(--surface-1) !important;
          border: 1px solid rgba(255, 255, 255, 0.04) !important;
          box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.015), 0 18px 42px rgba(3, 8, 18, 0.14);
        }

        /* Inner cards skip backdrop-filter too (the root cause of top-edge clipping artifacts);
           keep the translucent white gradient so bright backgrounds show through, without white edges on scroll */
        .region-black-theme .panel-muted {
          background: linear-gradient(180deg, rgba(255,255,255,0.045) 0%, rgba(255,255,255,0.018) 100%) !important;
          border: 1px solid rgba(255,255,255,0.05) !important;
          box-shadow: inset 0 0 0 1px rgba(255,255,255,0.012);
          border-radius: 16px !important;
          padding: 18px;
        }

        .dashboard-quick-action {
          width: 36px;
          height: 36px;
          border-radius: 12px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid transparent;
          color: var(--text-secondary);
          transition: all 0.3s ease;
          cursor: pointer;
          position: relative;
          text-decoration: none;
        }

        .dashboard-quick-action:hover {
          background: rgba(255, 255, 255, 0.1);
          color: #fff;
          box-shadow: 0 0 15px rgba(54, 124, 247, 0.3);
          border-color: rgba(54, 124, 247, 0.4);
        }

        .hq-hero {
          display: flex;
          flex-wrap: wrap;
          align-items: flex-end;
          justify-content: space-between;
          gap: 24px 32px;
        }

        .organization-row-gl {
          transition: background 0.3s ease;
        }

        .organization-row-gl:hover {
          background: rgba(255, 255, 255, 0.05) !important;
        }

        .dashboard-hero-search {
          width: min(360px, 100%);
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 14px;
          border-radius: 16px;
          background: rgba(255, 255, 255, 0.04);
          border: 1px solid rgba(255,255,255,0.06);
          box-shadow: inset 0 1px 1px rgba(255,255,255,0.04);
        }

        .dashboard-hero-search input {
          flex: 1;
          border: none;
          outline: none;
          background: transparent;
          color: #fff;
          font-size: 13px;
        }

        .dashboard-hero-search input::placeholder {
          color: rgba(248,250,252,0.35);
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>

      <div className="dashboard-body">
        <section className="dashboard-panel panel-section">
          <div className="hq-hero">
          <div style={{ position: 'relative', display: 'flex', flexDirection: 'column' }}>
            <div style={{ fontSize: 13, color: 'var(--text-dim)', fontWeight: 500, marginBottom: 4, letterSpacing: '0.02em' }}>
              {todayStr}
            </div>
            <h1 style={{ fontSize: 32, fontWeight: 850, color: '#fff', textShadow: '0 0 40px rgba(54, 124, 247, 0.4)', margin: 0, letterSpacing: '-0.02em' }}>
              {greeting}, {displayName}
            </h1>
            <div style={{ marginTop: 10, maxWidth: 820, fontSize: 13, lineHeight: 1.8, color: 'var(--text-secondary)' }}>
              Coverage and activity across every region.
            </div>
            <div className="dashboard-tabs" role="tablist" style={{ marginTop: 28, display: 'inline-flex', alignSelf: 'flex-start' }}>
              <TabButton active={activeTab === 'overview'} icon={BarChart3} label="Overview" onClick={() => setActiveTab('overview')} />
              <TabButton active={activeTab === 'hq'} icon={Landmark} label="HQ" onClick={() => setActiveTab('hq')} />
              <TabButton active={activeTab === 'regions'} icon={Building2} label="Regions" onClick={() => setActiveTab('regions')} />
              <TabButton active={activeTab === 'local'} icon={ClipboardList} label="Local" onClick={() => setActiveTab('local')} />
            </div>
          </div>
          <div className="hq-hero__side">
          <span className="hq-hero__announce"><AnnouncementBell /></span>
          <HeroStats coverage={data.geoCoverage} />
          </div>
          </div>
        </section>

        {activeTab === 'overview' && (
          <>
            <section className="dashboard-panel panel-section">
              <UsRegionMap
                regions={data.regions}
                geoCoverage={data.geoCoverage}
                quarterLabel={data.currentQuarterLabel}
                insights={insights}
              />
            </section>

            {insights && (
              <>
                <KeyMetricsPanel data={insights}>
                  {(data.anomalyCounts.employee > 0 || data.anomalyCounts.info > 0) && (
                <div style={{ display: 'flex', gap: 16, marginTop: 16 }}>
                  {data.anomalyCounts.employee > 0 && (
                    <a href={`/records?displayStatus=${encodeURIComponent('Owner Inactive')}`} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', borderRadius: 8, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', color: 'var(--error)', fontSize: 13, fontWeight: 500, textDecoration: 'none' }}>
                      <span style={{ fontSize: 16 }}>●</span> Owner inactive: {data.anomalyCounts.employee}
                    </a>
                  )}
                  {data.anomalyCounts.info > 0 && (
                    <a href={`/records?displayStatus=${encodeURIComponent('Incomplete Info')}`} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', borderRadius: 8, background: 'rgba(168,85,247,0.08)', border: '1px solid rgba(168,85,247,0.2)', color: '#7c3aed', fontSize: 13, fontWeight: 500, textDecoration: 'none' }}>
                      <span style={{ fontSize: 16 }}>●</span> Incomplete info: {data.anomalyCounts.info}
                    </a>
                  )}
                </div>
              )}
                </KeyMetricsPanel>
                <RelTargetCoveragePanel data={insights} />
                <RelationshipMixPanel data={insights} focus={mixFocus} onFocusChange={setMixFocus} />
              </>
            )}
          </>
        )}

        {activeTab === 'hq' && (hqInsights ? (
          <>
            <KeyMetricsPanel data={hqInsights} title="HQ Key Metrics" scope="region=HQ" />
            <RelTargetCoveragePanel data={hqInsights} />
            <RelationshipMixPanel data={hqInsights} focus={hqFocus} onFocusChange={setHqFocus} scope="region=HQ" />
          </>
        ) : (
          <section className="dashboard-panel panel-section">
            <table className="ri-table"><tbody><TableSkeleton columns={4} rows={4} /></tbody></table>
          </section>
        ))}

        {activeTab === 'regions' && (
          <section className="dashboard-panel panel-section">
            <SectionHeader title="Region Comparison" emphasis="section" />
            <p style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 20, marginTop: -6, letterSpacing: '0.02em' }}>
              Target coverage, key contacts and follow-up across regions. Open a row for its gaps and mix.
            </p>
            {insights ? (
              <ComparisonTable
                label="Region"
                rows={insights.rows}
                hqRow={insights.hqRow}
                recordsHref={(row) => `/records?region=${encodeURIComponent(row.name)}`}
                onOpenRow={(row) => { setLocalRegion(row.name); setActiveTab('local'); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
                openLabel={(row) => `View ${row.name} in Local`}
              />
            ) : (
              <table className="ri-table"><tbody><TableSkeleton columns={8} rows={5} /></tbody></table>
            )}
          </section>
        )}

        {activeTab === 'local' && (
          <section className="dashboard-panel panel-section">
            <SectionHeader
              title="Office Comparison"
              emphasis="section"
              action={(
                <DropdownSelect
                  value={localRegion}
                  onChange={setLocalRegion}
                  options={LOCAL_REGION_OPTIONS}
                  ariaLabel="Select region"
                  searchable
                  style={{ width: 180 }}
                />
              )}
            />
            <p style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 20, marginTop: -6, letterSpacing: '0.02em' }}>
              Each office in {localRegion}, as its region head sees it. Open a row for its gaps and mix.
            </p>
            {localInsights ? (
              <ComparisonTable
                key={localRegion}
                label="Office"
                rows={localInsights.rows}
                recordsHref={(row) => `/records?region=${encodeURIComponent(localRegion)}&ownerOrgName=${encodeURIComponent(row.name)}`}
              />
            ) : (
              <table className="ri-table"><tbody><TableSkeleton columns={8} rows={5} /></tbody></table>
            )}
          </section>
        )}

      </div>


    </div>
  )
}
