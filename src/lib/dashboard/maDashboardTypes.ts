import type { CountItem } from './utils'

export interface MADashboardTask {
  id: number
  recordId: number
  contactName: string
  orgName: string
  daysUntilDue: number
  status: 'overdue' | 'near_due'
  latestInteractionDate: string
  dueDate: string
  type: string
  region: string
}

export interface MADashboardCalendarEvent {
  date: string
  label: string
  type: 'holiday' | 'task' | 'reminder' | 'deadline'
}

export interface MADashboardAnnouncement {
  id: number
  title: string
  content: string
  priority: 'normal' | 'high' | 'urgent'
  isPinned?: boolean
  createdAt: string
}

export interface MADashboardData {
  workspaceName: string
  lastUpdatedAt: string | null
  myStats: {
    totalRecords: number
    totalInteractions: number
    overdueCount: number
    nearDueCount: number
    maintenanceRate: number
    updateCoverageRate: number
    byType: Array<CountItem & { color: string }>
    byTargetList: CountItem[]
  }
  pendingTasks: MADashboardTask[]
  calendarEvents: MADashboardCalendarEvent[]
  announcements: MADashboardAnnouncement[]
  anomalyCounts: { employee: number; info: number }
}
