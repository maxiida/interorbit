import type { RegionDashboardAiInput } from '@/lib/ai/types'
import type { QualityLevel, QualityRegion, QualityType } from '@/lib/mock/dashboardData'
import type { RegionAnnouncementItem } from './regionDashboardTypes'
import type { CountItem } from './utils'
import type { TargetPanelData } from './targetPanelConfig'

export interface HQTargetCoverageItem extends CountItem {
  ratio: number
}

export interface HQSummaryMetrics {
  totalRelations: number
  totalTargetCategories: number
  coveredTargetCategories: number
  targetCoverageRate: number
  maintenanceRate: number
  updateRate: number
  targetMaintenanceRate: number
  targetUpdateRate: number
  qualityLevel: QualityLevel
  qualityRegion: QualityRegion
  qualityType: QualityType
  targetList: HQTargetCoverageItem[]
  targetPanel?: TargetPanelData
}

export interface HQMetricsWindow {
  key: string
  label: string
  year: number
  quarter?: number
  totalRecords: number
  visitCoverageRate: number
  updateCoverageRate: number
  targetRelationshipCoverageRate: number
  targetVisitCoverageRate: number
  targetUpdateCoverageRate: number
}

export interface HQRegionComparisonStat extends HQSummaryMetrics {
  name: string
  topCities: CountItem[]
  quarterSeries: HQMetricsWindow[]
  /** Distinct cities with relationships */
  cityCount?: number
  /** Relationships per state code, for records whose city resolves to a state */
  stateCounts?: Record<string, number>
}

export interface AnomalyCounts {
  employee: number
  info: number
}

export interface HQGeoCoverage {
  /** Number of regions with relationship data (excluding HQ/unassigned) */
  regionCount: number
  /** Number of states covered */
  stateCount: number
  /** Number of cities covered (after normalizing and deduplicating) */
  cityCount: number
  /** Total active relationships */
  totalRelations: number
  /** The same totals as of the start of the current quarter, used to show growth */
  previous?: { stateCount: number; cityCount: number; totalRelations: number }
}

export interface HQDashboardData {
  currentQuarterLabel: string
  lastUpdatedAt: string | null
  overview: HQSummaryMetrics & {
    aiContext: RegionDashboardAiInput
  }
  hqRelations: HQSummaryMetrics
  regions: HQRegionComparisonStat[]
  geoCoverage: HQGeoCoverage
  announcements: RegionAnnouncementItem[]
  anomalyCounts: AnomalyCounts
  metadata: {
    totalRegions: number
    totalActiveTargets: number
  }
  maintenance: {
    overview: {
      quarterSeries: HQMetricsWindow[]
    }
    hqRelations: {
      quarterSeries: HQMetricsWindow[]
    }
  }
}
