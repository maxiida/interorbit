import type { QualityLevel, QualityRegion, QualityType } from '@/lib/mock/dashboardData'
import type { RegionDashboardAiInput } from '@/lib/ai/types'
import type { TargetPanelData } from './targetPanelConfig'

export interface RegionCountItem {
  name: string
  count: number
}

export interface RegionTypeShareItem extends RegionCountItem {
  color: string
}

export interface RegionOrganizationStat {
  name: string
  kind: 'office' | 'ma'
  total: number
  targetCount: number
  totalTargetCategories: number
  targetCoverageRate: number
  coveredTargetCategories: number
  targetVisitCoverageRate: number
  targetVisitedCategories: number
  targetUpdateCoverageRate: number
  targetUpdatedCategories: number
  overallVisitRate: number
  visitedRecords: number
  overallUpdateRate: number
  updatedRecords: number
  maintenanceRate: number
  targetMaintenanceRate: number
  overdueCount: number
  cityCount: number
  qualityLevel: QualityLevel
  qualityRegion: QualityRegion
  qualityType: QualityType
  topTargets: RegionCountItem[]
  topCities: RegionCountItem[]
}

export interface RegionMaintenanceHistoryItem {
  label: string
  maintenanceRate: number
  targetMaintenanceRate: number
  totalRecords: number
  updatedRecords: number
  source: 'snapshot'
}

export interface RegionMetricsWindow {
  key: string
  label: string
  year: number
  quarter?: number
  totalRecords: number
  targetRecords: number
  visitCoverageRate: number
  visitedRecords: number
  updateCoverageRate: number
  updatedRecords: number
  targetRelationshipCoverageRate: number
  coveredTargetCategories: number
  totalTargetCategories: number
  targetVisitCoverageRate: number
  targetVisitedRecords: number
  targetUpdateCoverageRate: number
  targetUpdatedRecords: number
}

export interface RegionAnnouncementItem {
  id: number
  title: string
  content: string
  priority: 'normal' | 'high' | 'urgent'
  isPinned?: boolean
  targetRegion?: string
  status: 'published' | 'draft' | 'scheduled'
  scheduledAt: string | null
  createdAt: string
  expiresAt: string | null
}

export interface RegionPendingApprovalItem {
  id: string
  type: 'update' | 'delete' | 'transfer'
  title: string
  applicant: string
  localOffice: string
  createdAt: string
}

export interface RegionDashboardData {
  regionName: string
  lastUpdatedAt: string | null
  aiContext: RegionDashboardAiInput
  overview: {
    total: number
    targetCount: number
    maintainedCount: number
    targetMaintainedCount: number
    overdueCount: number
    maintenanceRate: number
    targetMaintenanceRate: number
    cityCount: number
    organizationCount: number
    typeShare: RegionTypeShareItem[]
    topTargets: RegionCountItem[]
    targetList?: RegionCountItem[]
    targetPanel?: TargetPanelData
    qualityLevel: QualityLevel
    qualityRegion: QualityRegion
    qualityType: QualityType
    quarterMetrics: {
      totalRecords: number
      visitCoverageRate: number
      visitedRecords: number
      updateCoverageRate: number
      updatedRecords: number
      targetRelationshipCoverageRate: number
      coveredTargetCategories: number
      totalTargetCategories: number
      targetVisitCoverageRate: number
      targetVisitedRecords: number
      targetUpdateCoverageRate: number
      targetUpdatedRecords: number
    }
  }
  organizations: RegionOrganizationStat[]
  unassignedOrgCount: number
  cityDistribution: RegionCountItem[]
  /** Every city with relationships (cityDistribution is the top 8), for the region map */
  cityCounts?: RegionCountItem[]
  maintenance: {
    quarterLabel: string
    history: RegionMaintenanceHistoryItem[]
    hasSnapshotHistory: boolean
    quarterSeries: RegionMetricsWindow[]
  }
  announcements: RegionAnnouncementItem[]
  pendingApprovals: {
    updateCount: number
    deleteCount: number
    transferCount: number
    total: number
    items: RegionPendingApprovalItem[]
  }
  anomalyCounts: { employee: number; info: number }
}
