import { countByState, summarizeCityStateCoverage } from '@/lib/geo/coverage'
import { getUsFederalHolidays } from '@/lib/usHolidays'
import type { MADashboardData } from '@/lib/dashboard/maDashboardTypes'
// ============================================================
// Dashboard mock data
// Covers the HQ, Region and Local dashboards
// ============================================================

import type { RegionDashboardAiInput } from '@/lib/ai/types'
import type {
  RegionDashboardData as DashboardRegionDashboardData,
  RegionMetricsWindow,
  RegionOrganizationStat,
} from '@/lib/dashboard/regionDashboardTypes'
import { HELIX_RECORDS } from './helixRecords'
import { REGION_CITIES, REGION_LIST, REGION_LOCAL_OFFICES, TARGET_LIST } from './constants'

// ── Dictionaries ────────────────────────────────────────────────

export { REGION_LIST } from './constants';

export const UNIT_LIST = [
  'Public Sector', 'Urban Operations', 'Industry Partnerships',
  'Financial Services', 'Enterprise Services', 'Consumer',
] as const;

// Re-export so components can import from a single mock entry point.
export { TARGET_LIST as TARGET_CATEGORIES } from './constants'

// 13 HQ relationship categories, grouped into three stakeholder types
export const HQ_CATEGORIES: { name: string; parentType: string }[] = [
  { name: 'Federal Agencies',       parentType: 'Government' },
  { name: 'State Agencies',   parentType: 'Government' },
  { name: 'City & County Agencies',   parentType: 'Government' },
  { name: 'Industry Regulators',   parentType: 'Government' },
  { name: 'Law Enforcement & Emergency', parentType: 'Government' },
  { name: 'Public Authorities',   parentType: 'Government' },
  { name: 'Policy Institutes',   parentType: 'Government' },
  { name: 'National Media',     parentType: 'Media' },
  { name: 'Business Media',       parentType: 'Media' },
  { name: 'Creators & KOLs',    parentType: 'Media' },
  { name: 'National Trade Associations', parentType: 'Industry & Community' },
  { name: 'Universities & Research',   parentType: 'Industry & Community' },
  { name: 'Independent Experts',   parentType: 'Industry & Community' },
];

export const TYPE_COLORS: Record<string, string> = {
  'Government': '#60A5FA',
  'Media':    '#A78BFA',
  'Industry & Community':   '#818CF8',
};

export const CHART_COLORS = [
  '#60A5FA', '#A78BFA', '#818CF8', '#94A3B8',
  '#DC2626', '#0891B2', '#9333EA', '#BE185D',
];

// ── Types ────────────────────────────────────────────────

export interface TargetCount   { name: string; count: number }
export interface RegionCount   { name: string; count: number }
export interface QualityLevel  { senior: number; mid: number; junior: number }
export interface QualityRegion { central: number; province: number; city: number; county: number; town: number; belowTown: number }
export interface QualityType   { admin: number; media: number; assoc: number; other: number }

export interface PendingApproval {
  id: number
  type: 'update' | 'delete' | 'transfer'
  title: string
  submittedBy: string
  region: string
  daysAgo: number
}

export interface AnnouncementItem {
  id: number
  title: string
  content: string
  priority: 'normal' | 'high' | 'urgent'
  publishedAt: string
}

// ── HQ dashboard types ─────────────────────────────────────────

export interface HQOverview {
  total: number
  hqCount: number
  regionCount: number
  outdatedCount: number
  byType: { name: string; count: number; color: string }[]
  targetListByType: {
    typeName: string
    color: string
    items: TargetCount[]
  }[]
}

export interface HQCategoryItem {
  name: string
  count: number
  parentType: string
}

export interface RegionStat {
  name: string
  total: number
  targetList: TargetCount[]
  qualityLevel: QualityLevel
  qualityRegion: QualityRegion
  qualityType: QualityType
  offices: { name: string; total: number }[]
  maintenanceRate: number
  targetCoverage: number
  topCities: { name: string; count: number }[]
  updateRate: number
  targetMaintenanceRate: number
  targetUpdateRate: number
  cityCount: number
  stateCounts: Record<string, number>
  quarterSeries: { key: string; label: string; year: number; quarter: 1 | 2 | 3 | 4; totalRecords: number }[]
}

export interface UnitStat {
  name: string
  total: number
  targetList: TargetCount[]
  byRegion: RegionCount[]
  qualityLevel: QualityLevel
  qualityRegion: QualityRegion
  qualityType: QualityType
}

export interface QuarterlyRate {
  region: string
  q1: number; q2: number; q3: number; q4: number
  targetCoverage: number
}

export interface GeoItem { name: string; count: number }

export interface HQDashboardData {
  overview: HQOverview
  hqCategories: HQCategoryItem[]
  regionData: RegionStat[]
  geoCoverage: import('@/lib/dashboard/hqDashboardTypes').HQGeoCoverage
  unitData: UnitStat[]
  quarterlyRates: QuarterlyRate[]
  pendingApprovals: PendingApproval[]
  geoDistribution: GeoItem[]
}

// ── Region dashboard types ─────────────────────────────────────

export interface MAOfficeStat {
  name: string
  total: number
  targetList: TargetCount[]
  qualityLevel: QualityLevel
  qualityRegion: QualityRegion
  qualityType: QualityType
  maintenanceRate: number
}

export interface RegionMaintenanceRates {
  current: { label: string; rate: number; target: number }[]
  history: { quarter: string; rate: number; targetCoverage: number }[]
  maRates: { name: string; rate: number }[]
}

export interface LegacyRegionDashboardData {
  overview: {
    region: string
    total: number
    targetList: TargetCount[]
    qualityLevel: QualityLevel
    qualityRegion: QualityRegion
    qualityType: QualityType
  }
  maOffices: MAOfficeStat[]
  maintenanceRates: RegionMaintenanceRates
  announcements: AnnouncementItem[]
  pendingApprovals: PendingApproval[]
}

// ── Local dashboard types ─────────────────────────────────────────

export interface CalendarEvent {
  date: string          // 'YYYY-MM-DD'
  label: string
  type: 'holiday' | 'task' | 'reminder' | 'deadline'
}


// ================================================================
// MOCK DATA
// ================================================================

// ── Helpers ────────────────────────────────────────────────

// Build a TargetCount[] over all TARGET_LIST items.
function mkTargetList(totals: number[], total?: number): TargetCount[] {
  return TARGET_LIST.map((name, i) => ({ name, count: totals[i] ?? 0 }))
}

// Slice of TARGET_LIST [from, to) paired with counts (for per-type groups).
function mkGroupTargetList(from: number, to: number, counts: number[]): TargetCount[] {
  return TARGET_LIST.slice(from, to).map((name, i) => ({ name, count: counts[i] ?? 0 }))
}

// Generate a plausible segment distribution from a single total (order follows TARGET_LIST).
const SEGMENT_SHARE = [0.22, 0.17, 0.08, 0.3, 0.1, 0.06, 0.04, 0.025, 0.005]
function mkTargetList32(t: number): TargetCount[] {
  return TARGET_LIST.map((name, i) => ({ name, count: Math.max(1, Math.round(t * (SEGMENT_SHARE[i] ?? 0))) }))
}

function mkOfficial2026CalendarEvents(): CalendarEvent[] {
  return getUsFederalHolidays(2026).map((holiday) => ({ ...holiday, type: 'holiday' as const }))
}

function mkQualityLevel(total: number): QualityLevel {
  const senior = Math.round(total * 0.18)
  const mid    = Math.round(total * 0.47)
  return { senior, mid, junior: total - senior - mid }
}

function mkQualityRegion(total: number): QualityRegion {
  const central   = Math.round(total * 0.04)
  const province  = Math.round(total * 0.18)
  const city      = Math.round(total * 0.41)
  const county    = Math.round(total * 0.22)
  const town      = Math.round(total * 0.10)
  const belowTown = Math.max(0, total - central - province - city - county - town)
  return { central, province, city, county, town, belowTown }
}

function mkQualityType(total: number, adminPct = 0.52, mediaPct = 0.31, otherPct = 0.05): QualityType {
  const admin = Math.round(total * adminPct)
  const media = Math.round(total * mediaPct)
  const other = Math.round(total * otherPct)
  return { admin, media, assoc: Math.max(0, total - admin - media - other), other }
}

// ── Geographic distribution (by state) ────────────────────────────────────────

export const GEO_DISTRIBUTION: GeoItem[] = [
  { name: 'California', count: 1124 },
  { name: 'Texas', count: 892 },
  { name: 'New York', count: 843 },
  { name: 'Florida', count: 687 },
  { name: 'Illinois', count: 612 },
  { name: 'Pennsylvania', count: 534 },
  { name: 'Washington', count: 498 },
  { name: 'Massachusetts', count: 476 },
  { name: 'Georgia', count: 389 },
  { name: 'Virginia', count: 356 },
  { name: 'New Jersey', count: 312 },
  { name: 'Ohio', count: 298 },
  { name: 'Michigan', count: 254 },
  { name: 'Colorado', count: 243 },
  { name: 'Arizona', count: 198 },
  { name: 'North Carolina', count: 187 },
  { name: 'Missouri', count: 176 },
  { name: 'Oregon', count: 164 },
  { name: 'Minnesota', count: 143 },
  { name: 'Tennessee', count: 128 },
]

// ── Region data ─────────────────────────────────────────────

const REGION_TOTALS: Record<string, number> = {
  'California': 728,
  'Texas': 654,
  'New York': 589,
  'Florida': 254,
  'Illinois': 198,
  'Pennsylvania': 376,
  'New Jersey': 267,
  'Washington': 398,
  'New England': 540,
  'Mid-Atlantic': 910,
  'Southeast': 281,
  'Great Lakes': 645,
  'Central Plains': 243,
  'Mountain West': 487,
  'Oregon': 276,
}

/** Synthetic totals the mock dashboards are drawn at, for scaling the sample records to the same size. */
export const MOCK_DASHBOARD_SCALE = {
  total: 7800,
  hq: 1200,
  region: (name: string) => REGION_TOTALS[name] ?? 100,
}

const REGION_TARGET_LISTS: Record<string, number[]> = {
  'California': [142,118,98,87,76,65,54,38],
  'Texas': [128,105,87,78,68,58,47,33],
  'New York': [115,94,79,70,60,51,42,28],
  'Florida': [49,40,34,30,26,22,18,12],
  'Illinois': [39,31,26,23,20,17,14,9],
  'Pennsylvania': [73,60,50,44,38,33,26,18],
  'New Jersey': [52,42,36,31,27,23,19,13],
  'Washington': [78,63,53,47,41,35,28,19],
  'New England': [106,85,72,63,55,47,38,25],
  'Mid-Atlantic': [178,145,122,108,93,80,65,44],
  'Southeast': [55,45,37,33,28,23,20,12],
  'Great Lakes': [125,103,86,76,65,56,46,31],
  'Central Plains': [47,38,32,28,24,21,17,11],
  'Mountain West': [95,78,65,58,50,43,35,24],
  'Oregon': [54,44,37,32,28,24,19,12],
}

const REGION_OFFICES: Record<string, string[]> = REGION_LOCAL_OFFICES

function buildRegionStat(name: string): RegionStat {
  const total = REGION_TOTALS[name] ?? 100
  const targetNums = REGION_TARGET_LISTS[name] ?? [20,16,13,12,10,9,7,5]
  const officeNames = REGION_OFFICES[name] ?? [`${name} Office`]
  const officeCount = officeNames.length
  const officeTotal = Math.round(total / officeCount)
  const topCities = (REGION_CITIES[name] ?? []).map((city, i) => ({ name: city, count: Math.max(1, Math.round(total * (0.32 - i * 0.05))) }))
  const seed = name.length
  const growth = 0.03 + (seed % 5) * 0.012
  const quarterSeries = Array.from({ length: 8 }, (_, i) => {
    const year = 2025 + Math.floor(i / 4)
    const quarter = ((i % 4) + 1) as 1 | 2 | 3 | 4
    return { key: `${year}-Q${quarter}`, label: `${year} Q${quarter}`, year, quarter, totalRecords: Math.round(total / (1 + growth) ** (7 - i)) }
  })
  const maintenanceRate = 0.72 + Math.round(Math.random() * 20) / 100
  return {
    name,
    total,
    targetList: mkTargetList32(total),
    qualityLevel:  mkQualityLevel(total),
    qualityRegion: mkQualityRegion(total),
    qualityType:   mkQualityType(total),
    offices: officeNames.map((n, i) => ({
      name: n,
      total: i === 0 ? total - officeTotal * (officeCount - 1) : officeTotal,
    })),
    maintenanceRate,
    updateRate: maintenanceRate - 0.04 - (seed % 3) * 0.03,
    targetMaintenanceRate: maintenanceRate - 0.06 + (seed % 4) * 0.02,
    targetUpdateRate: maintenanceRate - 0.11 + (seed % 5) * 0.02,
    cityCount: topCities.length,
    stateCounts: countByState(topCities.map(city => ({ city: city.name, count: city.count }))),
    quarterSeries,
    targetCoverage:  0.68 + Math.round(Math.random() * 18) / 100,
    topCities,
  }
}

function buildMockGeoCoverage() {
  const coverage = summarizeCityStateCoverage(REGION_LIST.flatMap(name => REGION_CITIES[name] ?? []))
  return {
    regionCount: REGION_LIST.length,
    stateCount: coverage.states.length,
    cityCount: coverage.cities.length,
    totalRelations: 7800,
    previous: { stateCount: coverage.states.length - 2, cityCount: coverage.cities.length - 5, totalRelations: 7486 },
  }
}

// ── HQ dashboard data ─────────────────────────────────────────────

const HQ_CAT_COUNTS = [180,156,132,124,82,118,68, 108,84,48, 60,28,12]

export const MOCK_HQ_DATA: HQDashboardData = {
  overview: {
    total: 7800,
    hqCount: 1200,
    regionCount: 6600,
    outdatedCount: 312,
    byType: [
      { name: 'Government', count: 3864, color: '#60A5FA' },
      { name: 'Media',    count: 2574, color: '#A78BFA' },
      { name: 'Industry & Community',   count: 1362, color: '#818CF8' },
      { name: 'Other',         count: 240,  color: '#94a3b8' },
    ],
    targetListByType: [
      {
        typeName: 'Government', color: '#60A5FA',
        items: mkGroupTargetList(0, 3, [1716,1326,624]),
      },
      {
        typeName: 'Media', color: '#A78BFA',
        items: mkGroupTargetList(3, 4, [2340]),
      },
      {
        typeName: 'Industry & Community', color: '#818CF8',
        items: mkGroupTargetList(4, 8, [780,468,312,196]),
      },
      {
        typeName: 'Other', color: '#94a3b8',
        items: mkGroupTargetList(8, 9, [240]),
      },
    ],
  },
  hqCategories: HQ_CATEGORIES.map((c, i) => ({
    name: c.name,
    count: HQ_CAT_COUNTS[i],
    parentType: c.parentType,
  })),
  regionData: REGION_LIST.map(buildRegionStat),
  geoCoverage: buildMockGeoCoverage(),
  unitData: [
    {
      name: 'Public Sector', total: 2134,
      targetList: mkTargetList([487,398,312,276,243,198,154,98]),
      byRegion: REGION_LIST.slice(0,8).map((n,i)=>({ name:n, count: 380-i*42 })),
      qualityLevel: mkQualityLevel(2134),
      qualityRegion: mkQualityRegion(2134),
      qualityType: mkQualityType(2134, 0.61, 0.24),
    },
    {
      name: 'Urban Operations', total: 1876,
      targetList: mkTargetList([432,354,278,243,214,174,135,86]),
      byRegion: REGION_LIST.slice(0,8).map((n,i)=>({ name:n, count: 334-i*37 })),
      qualityLevel: mkQualityLevel(1876),
      qualityRegion: mkQualityRegion(1876),
      qualityType: mkQualityType(1876, 0.57, 0.27),
    },
    {
      name: 'Industry Partnerships', total: 1543,
      targetList: mkTargetList([356,291,228,200,176,143,111,70]),
      byRegion: REGION_LIST.slice(0,8).map((n,i)=>({ name:n, count: 274-i*30 })),
      qualityLevel: mkQualityLevel(1543),
      qualityRegion: mkQualityRegion(1543),
      qualityType: mkQualityType(1543, 0.49, 0.32),
    },
    {
      name: 'Financial Services', total: 1298,
      targetList: mkTargetList([298,245,192,168,148,120,93,59]),
      byRegion: REGION_LIST.slice(0,8).map((n,i)=>({ name:n, count: 231-i*25 })),
      qualityLevel: mkQualityLevel(1298),
      qualityRegion: mkQualityRegion(1298),
      qualityType: mkQualityType(1298, 0.45, 0.34),
    },
    {
      name: 'Enterprise Services', total: 987,
      targetList: mkTargetList([227,186,146,128,113,91,71,45]),
      byRegion: REGION_LIST.slice(0,8).map((n,i)=>({ name:n, count: 175-i*19 })),
      qualityLevel: mkQualityLevel(987),
      qualityRegion: mkQualityRegion(987),
      qualityType: mkQualityType(987, 0.43, 0.35),
    },
    {
      name: 'Consumer', total: 812,
      targetList: mkTargetList([187,153,120,105,93,75,58,37]),
      byRegion: REGION_LIST.slice(0,8).map((n,i)=>({ name:n, count: 144-i*16 })),
      qualityLevel: mkQualityLevel(812),
      qualityRegion: mkQualityRegion(812),
      qualityType: mkQualityType(812, 0.38, 0.38),
    },
  ],
  quarterlyRates: REGION_LIST.map((name) => ({
    region: name,
    q1: 0.65 + Math.round(Math.random() * 22) / 100,
    q2: 0.70 + Math.round(Math.random() * 20) / 100,
    q3: 0.72 + Math.round(Math.random() * 18) / 100,
    q4: 0.75 + Math.round(Math.random() * 16) / 100,
    targetCoverage: 0.68 + Math.round(Math.random() * 20) / 100,
  })),
  pendingApprovals: [
    { id:1, type:'update',   title:'Update contact info for "LA County Industry & Technology"', submittedBy:'James Carter',   region:'California', daysAgo:1 },
    { id:2, type:'delete',   title:'Delete duplicate "Houston Ledger" record', submittedBy:'Daniel Brooks',   region:'Texas', daysAgo:2 },
    { id:3, type:'transfer', title:'Transfer records under "National Courier"',   submittedBy:'Sarah Thompson',   region:'Mid-Atlantic', daysAgo:3 },
    { id:4, type:'update',   title:'Update contact info for "New York City Ledger"',   submittedBy:'Ryan Mitchell',   region:'New York', daysAgo:4 },
    { id:5, type:'delete',   title:'Delete expired relationship records (2)', submittedBy:'Kevin Walsh',   region:'Mountain West', daysAgo:5 },
  ],
  geoDistribution: GEO_DISTRIBUTION,
}

// ── Region dashboard data ─────────────────────────────────────────

function buildMockRegionMetricsWindow(params: {
  key: string
  label: string
  year: number
  quarter?: number
  totalRecords: number
  targetRecords: number
  visitCoverageRate: number
  updateCoverageRate: number
  targetRelationshipCoverageRate: number
  totalTargetCategories: number
  targetVisitCoverageRate: number
  targetUpdateCoverageRate: number
}): RegionMetricsWindow {
  const {
    key,
    label,
    year,
    quarter,
    totalRecords,
    targetRecords,
    visitCoverageRate,
    updateCoverageRate,
    targetRelationshipCoverageRate,
    totalTargetCategories,
    targetVisitCoverageRate,
    targetUpdateCoverageRate,
  } = params

  const visitedRecords = Math.round(totalRecords * visitCoverageRate)
  const updatedRecords = Math.round(totalRecords * updateCoverageRate)
  const coveredTargetCategories = Math.round(totalTargetCategories * targetRelationshipCoverageRate)
  const targetVisitedRecords = Math.round(targetRecords * targetVisitCoverageRate)
  const targetUpdatedRecords = Math.round(targetRecords * targetUpdateCoverageRate)

  return {
    key,
    label,
    year,
    quarter,
    totalRecords,
    targetRecords,
    visitCoverageRate,
    visitedRecords,
    updateCoverageRate,
    updatedRecords,
    targetRelationshipCoverageRate,
    coveredTargetCategories,
    totalTargetCategories,
    targetVisitCoverageRate,
    targetVisitedRecords,
    targetUpdateCoverageRate,
    targetUpdatedRecords,
  }
}

function buildMockRegionOrganizationStat(params: {
  name: string
  kind: 'office' | 'ma'
  total: number
  targetRecords: number
  totalTargetCategories: number
  targetCoverageRate: number
  visitCoverageRate: number
  updateCoverageRate: number
  maintenanceRate: number
  targetMaintenanceRate: number
  qualityLevel: QualityLevel
  qualityRegion: QualityRegion
  qualityType: QualityType
  topTargets: TargetCount[]
}): RegionOrganizationStat {
  const {
    name,
    kind,
    total,
    targetRecords,
    totalTargetCategories,
    targetCoverageRate,
    visitCoverageRate,
    updateCoverageRate,
    maintenanceRate,
    targetMaintenanceRate,
    qualityLevel,
    qualityRegion,
    qualityType,
    topTargets,
  } = params

  const coveredTargetCategories = Math.round(totalTargetCategories * targetCoverageRate)
  const targetVisitedCategories = Math.round(totalTargetCategories * visitCoverageRate)
  const targetUpdatedCategories = Math.round(totalTargetCategories * updateCoverageRate)

  return {
    name,
    kind,
    total,
    targetCount: targetRecords,
    totalTargetCategories,
    targetCoverageRate,
    coveredTargetCategories,
    targetVisitCoverageRate: visitCoverageRate,
    targetVisitedCategories,
    targetUpdateCoverageRate: updateCoverageRate,
    targetUpdatedCategories,
    overallVisitRate: visitCoverageRate,
    visitedRecords: Math.round(total * visitCoverageRate),
    overallUpdateRate: updateCoverageRate,
    updatedRecords: Math.round(total * updateCoverageRate),
    maintenanceRate,
    targetMaintenanceRate,
    overdueCount: Math.max(total - Math.round(total * maintenanceRate), 0),
    cityCount: Math.max(Math.min(Math.round(total / 35), 8), 1),
    qualityLevel,
    qualityRegion,
    qualityType,
    topTargets: topTargets.slice(0, 6),
    topCities: [],
  }
}

function buildMockRegionAiContext(params: {
  regionName: string
  periodLabel: string
  totalRelations: number
  targetCoverage: number
  visitCoverage: number
  updateCoverage: number
  targetVisitCoverage: number
  targetUpdateCoverage: number
  qualityLevel: QualityLevel
  qualityRegion: QualityRegion
  qualityType: QualityType
  targetList: TargetCount[]
  organizations: RegionOrganizationStat[]
}): RegionDashboardAiInput {
  const {
    regionName,
    periodLabel,
    totalRelations,
    targetCoverage,
    visitCoverage,
    updateCoverage,
    targetVisitCoverage,
    targetUpdateCoverage,
    qualityLevel,
    qualityRegion,
    qualityType,
    targetList,
    organizations,
  } = params

  return {
    regionName,
    periodLabel,
    core: {
      totalRelations,
      targetCoverage,
      visitCoverage,
      updateCoverage,
      targetVisitCoverage,
      targetUpdateCoverage,
    },
    delta: {
      totalRelations: 0.06,
      targetCoverage: 0.03,
      visitCoverage: 0.02,
      updateCoverage: 0.015,
      targetVisitCoverage: 0.028,
      targetUpdateCoverage: 0.022,
    },
    titleDistribution: {
      high: qualityLevel.senior,
      mid: qualityLevel.mid,
      low: qualityLevel.junior,
    },
    adminDistribution: {
      provincePlus: qualityRegion.central + qualityRegion.province,
      city: qualityRegion.city,
      district: qualityRegion.county,
      town: qualityRegion.town + qualityRegion.belowTown,
    },
    relationTypeDistribution: {
      government: qualityType.admin,
      media: qualityType.media,
      association: qualityType.assoc,
    },
    targetList: targetList.map((item) => ({
      name: item.name,
      count: item.count,
      ratio: totalRelations > 0 ? item.count / totalRelations : 0,
    })),
    subMAs: organizations
      .filter((item) => item.kind === 'ma')
      .map((item) => ({
        name: item.name,
        coverage: item.targetCoverageRate,
        visit: item.targetVisitCoverageRate,
        update: item.targetUpdateCoverageRate,
        total: item.total,
      })),
  }
}

const demoDate = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const DEMO_ANNOUNCEMENTS: AnnouncementItem[] = [
      {
        id: 1,
        priority: 'urgent',
        title: 'Target list for next quarter',
        content: 'Each region: add next quarter\u2019s local targets by the end of the month, focusing on regulators, utilities and media. HQ reviews coverage next month.',
        publishedAt: demoDate(-2),
      },
      {
        id: 2,
        priority: 'high',
        title: 'Key media relationships are going cold',
        content: 'Several editors and senior reporters have not been reached in 60+ days. Check your overdue list and set a next step for each.',
        publishedAt: demoDate(-7),
      },
      {
        id: 3,
        priority: 'normal',
        title: 'Relationship data quality review',
        content: 'HQ reviews data quality mid-month. Check that key contacts have a Level, a relationship strength and a recent interaction.',
        publishedAt: demoDate(-12),
      },
      {
        id: 4,
        priority: 'normal',
        title: 'Training: the new relationship model',
        content: 'Region leads: join the online session on Type, Level, relationship strength and target lists.',
        publishedAt: demoDate(-17),
      },
];

/** Every city with relationships in a region: the region's city list plus the cities the sample records name. */
function buildMockCityCounts(region: string, total: number) {
  const counts = new Map<string, number>()
  ;(REGION_CITIES[region] ?? []).forEach((city, i) => counts.set(city, Math.max(2, Math.round(total * Math.max(0.04, 0.3 - i * 0.05)))))
  HELIX_RECORDS.filter((r) => r.region === region && r.city).forEach((r) => counts.set(r.city, (counts.get(r.city) || 0) + 3))
  return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
}

export function getMockRegionData(region: string): DashboardRegionDashboardData {
  const stat = buildRegionStat(region)
  const legacyData: LegacyRegionDashboardData = {
    overview: {
      region,
      total: stat.total,
      targetList: stat.targetList,
      qualityLevel: stat.qualityLevel,
      qualityRegion: stat.qualityRegion,
      qualityType: stat.qualityType,
    },
    maOffices: stat.offices.map((o) => ({
      name: o.name,
      total: o.total,
      targetList: mkTargetList32(o.total),
      qualityLevel: mkQualityLevel(o.total),
      qualityRegion: mkQualityRegion(o.total),
      qualityType: mkQualityType(o.total),
      maintenanceRate: 0.68 + Math.round(Math.random() * 24) / 100,
    })),
    maintenanceRates: {
      current: [
        { label: 'Quarterly freshness', rate: 0.82, target: 0.90 },
        { label: 'Target engagement rate', rate: 0.76, target: 0.85 },
        { label: 'High-priority engagement rate', rate: 0.91, target: 0.95 },
      ],
      history: [
        { quarter: '2025 Q1', rate: 0.71, targetCoverage: 0.64 },
        { quarter: '2025 Q2', rate: 0.74, targetCoverage: 0.68 },
        { quarter: '2025 Q3', rate: 0.78, targetCoverage: 0.71 },
        { quarter: '2025 Q4', rate: 0.82, targetCoverage: 0.76 },
        { quarter: '2026 Q1', rate: 0.82, targetCoverage: 0.78 },
      ],
      maRates: stat.offices.map((o) => ({
        name: o.name,
        rate: 0.65 + Math.round(Math.random() * 28) / 100,
      })),
    },
    announcements: DEMO_ANNOUNCEMENTS,
    pendingApprovals: [
      { id: 1, type: 'update', title: 'Update organization for "Robert Kim"', submittedBy: 'Amy Patel', region, daysAgo: 1 },
      { id: 2, type: 'delete', title: 'Delete a media contact record', submittedBy: 'Mark Sullivan', region, daysAgo: 2 },
      { id: 3, type: 'transfer', title: 'Transfer records from a departed employee (6)', submittedBy: 'Alex Turner', region, daysAgo: 3 },
    ],
  }

  const targetCount = legacyData.overview.targetList.reduce((sum, item) => sum + item.count, 0)
  const maintainedCount = Math.round(legacyData.overview.total * legacyData.maintenanceRates.current[0].rate)
  const targetMaintainedCount = Math.round(targetCount * legacyData.maintenanceRates.current[1].rate)
  const totalTargetCategories = legacyData.overview.targetList.filter((item) => item.count > 0).length
  const regionTargetCoverage = Math.max(
    legacyData.maintenanceRates.history[legacyData.maintenanceRates.history.length - 1]?.targetCoverage || 0,
    0,
  )

  const organizations: RegionOrganizationStat[] = [
    buildMockRegionOrganizationStat({
      name: region,
      kind: 'office',
      total: legacyData.overview.total,
      targetRecords: targetCount,
      totalTargetCategories,
      targetCoverageRate: regionTargetCoverage,
      visitCoverageRate: 0.78,
      updateCoverageRate: legacyData.maintenanceRates.current[0].rate,
      maintenanceRate: legacyData.maintenanceRates.current[0].rate,
      targetMaintenanceRate: legacyData.maintenanceRates.current[1].rate,
      qualityLevel: legacyData.overview.qualityLevel,
      qualityRegion: legacyData.overview.qualityRegion,
      qualityType: legacyData.overview.qualityType,
      topTargets: legacyData.overview.targetList,
    }),
    ...legacyData.maOffices.map((office, index) =>
      buildMockRegionOrganizationStat({
        name: office.name,
        kind: 'ma',
        total: office.total,
        targetRecords: office.targetList.reduce((sum, item) => sum + item.count, 0),
        totalTargetCategories,
        targetCoverageRate: Math.max(0.52, regionTargetCoverage - 0.08 + index * 0.03),
        visitCoverageRate: Math.max(0.58, office.maintenanceRate - 0.04),
        updateCoverageRate: Math.max(0.5, office.maintenanceRate - 0.08),
        maintenanceRate: office.maintenanceRate,
        targetMaintenanceRate: Math.max(0.55, office.maintenanceRate - 0.05),
        qualityLevel: office.qualityLevel,
        qualityRegion: office.qualityRegion,
        qualityType: office.qualityType,
        topTargets: office.targetList,
      }),
    ),
  ]

  const quarterSeries = legacyData.maintenanceRates.history.map((item, index) => {
    const match = item.quarter.match(/^(\d{4}) Q([1-4])$/)
    const year = match ? Number(match[1]) : 2026
    const quarter = match ? Number(match[2]) : index + 1
    const totalRecords = Math.round(legacyData.overview.total * (0.8 + index * 0.05))
    const targetRecords = Math.round(targetCount * (0.82 + index * 0.04))

    return buildMockRegionMetricsWindow({
      key: `${year}-Q${quarter}`,
      label: item.quarter,
      year,
      quarter: quarter as 1 | 2 | 3 | 4,
      totalRecords,
      targetRecords,
      visitCoverageRate: Math.max(0.55, item.rate - 0.06),
      updateCoverageRate: item.rate,
      targetRelationshipCoverageRate: item.targetCoverage,
      totalTargetCategories,
      targetVisitCoverageRate: Math.max(0.58, item.targetCoverage + 0.09),
      targetUpdateCoverageRate: Math.max(0.56, item.targetCoverage + 0.06),
    })
  })

  const latestQuarter = quarterSeries[quarterSeries.length - 1]
  const aiContext = buildMockRegionAiContext({
    regionName: region,
    periodLabel: latestQuarter?.label || '2026 Q1',
    totalRelations: latestQuarter?.totalRecords || legacyData.overview.total,
    targetCoverage: latestQuarter?.targetRelationshipCoverageRate || regionTargetCoverage,
    visitCoverage: latestQuarter?.visitCoverageRate || 0.76,
    updateCoverage: latestQuarter?.updateCoverageRate || legacyData.maintenanceRates.current[0].rate,
    targetVisitCoverage: latestQuarter?.targetVisitCoverageRate || 0.84,
    targetUpdateCoverage: latestQuarter?.targetUpdateCoverageRate || 0.81,
    qualityLevel: legacyData.overview.qualityLevel,
    qualityRegion: legacyData.overview.qualityRegion,
    qualityType: legacyData.overview.qualityType,
    targetList: legacyData.overview.targetList,
    organizations,
  })

  return {
    regionName: region,
    unassignedOrgCount: 0,
    lastUpdatedAt: '2026-04-24T09:00:00.000Z',
    aiContext,
    overview: {
      total: legacyData.overview.total,
      targetCount,
      maintainedCount,
      targetMaintainedCount,
      overdueCount: Math.max(legacyData.overview.total - maintainedCount, 0),
      maintenanceRate: legacyData.maintenanceRates.current[0].rate,
      targetMaintenanceRate: legacyData.maintenanceRates.current[1].rate,
      cityCount: Math.max(legacyData.maOffices.length + 2, 1),
      organizationCount: legacyData.maOffices.length,
      typeShare: [
        { name: 'Government', count: legacyData.overview.qualityType.admin, color: '#60A5FA' },
        { name: 'Media', count: legacyData.overview.qualityType.media, color: '#A78BFA' },
        { name: 'Industry & Community', count: legacyData.overview.qualityType.assoc, color: '#818CF8' },
        { name: 'Other', count: legacyData.overview.qualityType.other, color: '#94a3b8' },
      ],
      topTargets: legacyData.overview.targetList,
      qualityLevel: legacyData.overview.qualityLevel,
      qualityRegion: legacyData.overview.qualityRegion,
      qualityType: legacyData.overview.qualityType,
      quarterMetrics: latestQuarter
        ? {
            totalRecords: latestQuarter.totalRecords,
            visitCoverageRate: latestQuarter.visitCoverageRate,
            visitedRecords: latestQuarter.visitedRecords,
            updateCoverageRate: latestQuarter.updateCoverageRate,
            updatedRecords: latestQuarter.updatedRecords,
            targetRelationshipCoverageRate: latestQuarter.targetRelationshipCoverageRate,
            coveredTargetCategories: latestQuarter.coveredTargetCategories,
            totalTargetCategories: latestQuarter.totalTargetCategories,
            targetVisitCoverageRate: latestQuarter.targetVisitCoverageRate,
            targetVisitedRecords: latestQuarter.targetVisitedRecords,
            targetUpdateCoverageRate: latestQuarter.targetUpdateCoverageRate,
            targetUpdatedRecords: latestQuarter.targetUpdatedRecords,
          }
        : {
            totalRecords: legacyData.overview.total,
            visitCoverageRate: 0,
            visitedRecords: 0,
            updateCoverageRate: 0,
            updatedRecords: 0,
            targetRelationshipCoverageRate: 0,
            coveredTargetCategories: 0,
            totalTargetCategories,
            targetVisitCoverageRate: 0,
            targetVisitedRecords: 0,
            targetUpdateCoverageRate: 0,
            targetUpdatedRecords: 0,
          },
    },
    organizations,
    cityDistribution: legacyData.maOffices.map((item) => ({
      name: item.name.replace(/ Office$/g, '').trim() || item.name,
      count: item.total,
    })),
    cityCounts: buildMockCityCounts(region, stat.total),
    maintenance: {
      quarterLabel: latestQuarter?.label || '2026 Q1',
      history: legacyData.maintenanceRates.history.map((item, index) => ({
        label: item.quarter,
        maintenanceRate: item.rate,
        targetMaintenanceRate: item.targetCoverage,
        totalRecords: quarterSeries[index]?.totalRecords || legacyData.overview.total,
        updatedRecords: quarterSeries[index]?.updatedRecords || Math.round(legacyData.overview.total * item.rate),
        source: 'snapshot',
      })),
      hasSnapshotHistory: true,
      quarterSeries,
    },
    announcements: legacyData.announcements.map((item) => ({
      id: item.id,
      title: item.title,
      content: item.content,
      priority: item.priority,
      status: 'published',
      scheduledAt: null,
      createdAt: `${item.publishedAt}T09:00:00.000Z`,
      expiresAt: null,
    })),
    pendingApprovals: {
      updateCount: legacyData.pendingApprovals.filter((item) => item.type === 'update').length,
      deleteCount: legacyData.pendingApprovals.filter((item) => item.type === 'delete').length,
      transferCount: legacyData.pendingApprovals.filter((item) => item.type === 'transfer').length,
      total: legacyData.pendingApprovals.length,
      items: legacyData.pendingApprovals.map((item) => ({
        id: String(item.id),
        type: item.type,
        title: item.title,
        applicant: item.submittedBy,
        localOffice: item.region,
        createdAt: `2026-04-${String(24 - item.daysAgo).padStart(2, '0')}T09:00:00.000Z`,
      })),
    },
    anomalyCounts: { employee: 0, info: 0 },
  }
}

// ── Local dashboard data ─────────────────────────────────────────────

export const MOCK_MA_DATA: MADashboardData = {
  workspaceName: 'Los Angeles Office',
  lastUpdatedAt: '2026-04-20T09:00:00.000Z',
  myStats: {
    totalRecords: 48,
    totalInteractions: 156,
    overdueCount: 3,
    nearDueCount: 5,
    maintenanceRate: 0.72,
    updateCoverageRate: 0.58,
    byType: [
      { name: 'Government', count: 26, color: '#60A5FA' },
      { name: 'Media',    count: 14, color: '#A78BFA' },
      { name: 'Industry & Community',   count: 8,  color: '#818CF8' },
    ],
    byTargetList: mkTargetList([12, 9, 8, 6, 5, 4, 3, 1]),
  },
  pendingTasks: [
    { id:1, recordId:1, contactName:'Steven Clark', orgName:'City Technology Department', daysUntilDue:-12, status:'overdue', latestInteractionDate:'2025-12-18', dueDate:'2026-03-18', type:'Government', region:'California' },
    { id:2, recordId:2, contactName:'Jessica Nguyen', orgName:'State Public Radio', daysUntilDue:-7, status:'overdue', latestInteractionDate:'2026-01-02', dueDate:'2026-04-02', type:'Media', region:'California' },
    { id:3, recordId:3, contactName:'Paul Henderson', orgName:'County Economic Development Office', daysUntilDue:-3, status:'overdue', latestInteractionDate:'2026-01-10', dueDate:'2026-04-10', type:'Government', region:'California' },
    { id:4, recordId:4, contactName:'Andrew Collins', orgName:'City Trade Association', daysUntilDue:5, status:'near_due', latestInteractionDate:'2026-01-20', dueDate:'2026-04-20', type:'Industry & Community', region:'California' },
    { id:5, recordId:5, contactName:'Lauren Diaz', orgName:'Business Journal', daysUntilDue:8, status:'near_due', latestInteractionDate:'2026-01-16', dueDate:'2026-04-16', type:'Media', region:'California' },
    { id:6, recordId:6, contactName:'Scott Parker', orgName:'Neighborhood Council', daysUntilDue:12, status:'near_due', latestInteractionDate:'2026-01-12', dueDate:'2026-04-12', type:'Government', region:'California' },
    { id:7, recordId:7, contactName:'Melissa Young', orgName:'County Innovation Office', daysUntilDue:15, status:'near_due', latestInteractionDate:'2026-01-08', dueDate:'2026-04-08', type:'Government', region:'California' },
    { id:8, recordId:8, contactName:'Brandon Hall', orgName:'University Research Institute', daysUntilDue:18, status:'near_due', latestInteractionDate:'2026-01-05', dueDate:'2026-04-05', type:'Industry & Community', region:'California' },
  ],
  calendarEvents: [
    ...mkOfficial2026CalendarEvents(),
    // 2026-12
    { date:'2026-12-03', label:'Port of LA briefing', type:'task' },
    { date:'2026-12-08', label:'Call Rosa Delgado', type:'task' },
    { date:'2026-12-08', label:'Send data to Jordan Lee', type:'task' },
    { date:'2026-12-09', label:'Mark Ellis due', type:'task' },
    { date:'2026-12-10', label:'Update strength ratings', type:'deadline' },
    { date:'2026-12-11', label:'Quarterly review', type:'reminder' },
    { date:'2026-12-12', label:'Vernon site visit', type:'reminder' },
    { date:'2026-12-15', label:'Grace Kim due', type:'task' },
    { date:'2026-12-17', label:'LADWP lunch', type:'reminder' },
    { date:'2026-12-22', label:'David Park due', type:'task' },
    { date:'2026-12-31', label:'Next quarter targets due', type:'deadline' },
    // 2026-04
    { date:'2026-04-15', label:'Q1 review', type:'deadline' },
    { date:'2026-04-20', label:'Target list training', type:'reminder' },
    { date:'2026-04-22', label:'Steven Clark due', type:'task' },
    { date:'2026-04-25', label:'Jessica Nguyen due', type:'task' },
    { date:'2026-04-30', label:'Q2 target entry deadline', type:'deadline' },
    // 2026-05
    { date:'2026-05-05', label:'Paul Henderson due', type:'task' },
    { date:'2026-05-15', label:'Data quality review starts', type:'reminder' },
    { date:'2026-05-20', label:'Data quality review ends', type:'deadline' },
    { date:'2026-05-31', label:'Q2 milestone', type:'deadline' },
    // 2026-06
    { date:'2026-06-19', label:'Juneteenth', type:'holiday' },
    { date:'2026-06-10', label:'Andrew Collins due', type:'task' },
    { date:'2026-06-18', label:'Half-year review', type:'deadline' },
  ],
  announcements: [],
  anomalyCounts: { employee: 1, info: 2 },
}
