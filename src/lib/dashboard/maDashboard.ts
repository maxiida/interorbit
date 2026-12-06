import { getUsFederalHolidays } from '@/lib/usHolidays'
import { buildPermissionFilter } from '@/lib/auth'
import type { SessionUser } from '@/lib/auth'
import prisma from '@/lib/prisma'
import type { MADashboardAnnouncement, MADashboardCalendarEvent, MADashboardData, MADashboardTask } from './maDashboardTypes'
import {
  TYPE_META,
  buildCountItems,
  calculateMaintenanceRate,
  getTypeBucket,
  isMaintainedWithinWindow,
  normalizeRawValue,
  normalizeText,
  RECENT_WINDOW_DAYS,
} from './utils'
import { isInsufficientTargetName } from './targetPanelConfig'
import { getRegionNameVariants, HQ_REGION } from '@/lib/constants'
import { buildAnnouncementSqlWhere } from '@/lib/announcementVisibility'
import {
  addLocalDays,
  formatLocalDateForFilename,
  getLocalQuarterStart,
  getLocalYear,
  nowLocal,
  parseLocalDate,
  startOfLocalDay,
} from '@/lib/appTime'

const DAY_MS = 24 * 60 * 60 * 1000

interface MARecord {
  id: number
  region: string
  orgName: string
  contactName: string
  stakeholderType: string
  targetCategoryList: string
  lastConfirmedAt: Date
  latestInteractionDate: string
  visitDates: Date[]
  maintainerOrg: string
}

function toDateString(date: Date) {
  return formatLocalDateForFilename(date)
}

function startOfDay(date: Date) {
  return startOfLocalDay(date)
}

function addDays(date: Date, days: number) {
  return addLocalDays(date, days)
}

function parseVisitDate(value: string | Date | null | undefined) {
  if (!value) return null
  return parseLocalDate(value)
}

function hasVisitWithinRange(record: Pick<MARecord, 'visitDates'>, start: Date, end: Date) {
  return record.visitDates.some(date => date >= start && date < end)
}

function buildWorkspaceName(user: SessionUser, records: MARecord[]) {
  if (normalizeText(user.localOffice)) return user.localOffice

  const topOrg = buildCountItems(records.map(record => record.maintainerOrg), 1)[0]?.name
  return topOrg || user.effectiveRegion || 'Unassigned org'
}

interface RawAnnouncementRow {
  id: number | bigint
  title: string
  content: string
  priority: string
  createdAt: string | Date
}

function parsePinnedAnnouncementTitle(rawTitle: string) {
  const title = normalizeText(rawTitle)
  const isPinned = title.startsWith('[Pinned]')
  return {
    isPinned,
    title: isPinned ? title.replace(/^(\[Pinned\])\s*/, '') : title,
  }
}

async function loadAnnouncements(user: SessionUser): Promise<MADashboardAnnouncement[]> {
  try {
    const now = nowLocal()
    // Accept announcements from HQ and regions
    const visibility = buildAnnouncementSqlWhere({
      region: user.effectiveRegion || '',
      roles: ['ALL', 'REGION', 'MA'],
      now,
    })
    const rows = normalizeRawValue(
      await prisma.$queryRawUnsafe<RawAnnouncementRow[]>(
        `SELECT id, title, content, priority, createdAt
           FROM announcements
          WHERE ${visibility.sql}
          ORDER BY createdAt DESC
          LIMIT 30`,
        ...visibility.params,
      ),
    )

    return rows
      .map((row) => {
        const parsed = parsePinnedAnnouncementTitle(row.title)
        const priority: MADashboardAnnouncement['priority'] =
          row.priority === 'urgent' || row.priority === 'high' ? row.priority : 'normal'

        return {
          id: Number(row.id),
          title: parsed.title || 'Untitled announcement',
          content: normalizeText(row.content),
          priority,
          isPinned: parsed.isPinned,
          createdAt: parseLocalDate(row.createdAt)?.toISOString() || '',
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

function buildTask(record: MARecord, today: Date): MADashboardTask | null {
  const dueDate = startOfDay(addDays(record.lastConfirmedAt, RECENT_WINDOW_DAYS))
  const todayStart = startOfDay(today)
  const daysUntilDue = Math.ceil((dueDate.getTime() - todayStart.getTime()) / DAY_MS)

  if (daysUntilDue < 0) {
    return {
      id: record.id,
      recordId: record.id,
      contactName: normalizeText(record.contactName) || 'No contact name',
      orgName: normalizeText(record.orgName) || 'Unnamed org',
      daysUntilDue,
      status: 'overdue',
      latestInteractionDate: normalizeText(record.latestInteractionDate) || toDateString(record.lastConfirmedAt),
      dueDate: toDateString(dueDate),
      type: TYPE_META[getTypeBucket(record.stakeholderType)].label,
      region: record.region,
    }
  }

  if (daysUntilDue <= 30) {
    return {
      id: record.id,
      recordId: record.id,
      contactName: normalizeText(record.contactName) || 'No contact name',
      orgName: normalizeText(record.orgName) || 'Unnamed org',
      daysUntilDue,
      status: 'near_due',
      latestInteractionDate: normalizeText(record.latestInteractionDate) || toDateString(record.lastConfirmedAt),
      dueDate: toDateString(dueDate),
      type: TYPE_META[getTypeBucket(record.stakeholderType)].label,
      region: record.region,
    }
  }

  return null
}

function buildCalendarEvents(tasks: MADashboardTask[], today: Date) {
  const currentYear = getLocalYear(today)
  const years = [currentYear, currentYear + 1]
  const events: MADashboardCalendarEvent[] = []
  years.forEach((year) => {
    events.push(...getUsFederalHolidays(year).map((holiday) => ({ ...holiday, type: 'holiday' as const })))
    events.push(
      { date: `${year}-03-31`, label: 'Q1 quarter end', type: 'deadline' },
      { date: `${year}-06-30`, label: 'Q2 quarter end', type: 'deadline' },
      { date: `${year}-09-30`, label: 'Q3 quarter end', type: 'deadline' },
      { date: `${year}-12-31`, label: 'Q4 quarter end', type: 'deadline' },
    )
  })

  const dueTaskGroups = new Map<string, MADashboardTask[]>()
  tasks.forEach((task) => {
    const list = dueTaskGroups.get(task.dueDate)
    if (list) list.push(task)
    else dueTaskGroups.set(task.dueDate, [task])
  })

  dueTaskGroups.forEach((groupedTasks, dueDate) => {
    const firstTask = groupedTasks[0]
    events.push({
      date: dueDate,
      label:
        groupedTasks.length === 1
          ? `${firstTask.orgName} due`
          : `${groupedTasks.length} relationships due`,
      type: 'task',
    })
  })

  const overdueCount = tasks.filter(task => task.status === 'overdue').length
  if (overdueCount > 0) {
    events.push({
      date: toDateString(today),
      label: `Overdue: ${overdueCount}`,
      type: 'reminder',
    })
  }

  return events.sort((a, b) => a.date.localeCompare(b.date))
}

export async function buildMADashboardData(user: SessionUser): Promise<MADashboardData> {
  const basePf = await buildPermissionFilter(user)
  // The ownerOrgId of HQ relationships is derived from the owner's org, so they land under some level-2 org.
  // They are not that org's regular responsibility, so they do not count toward personal or level-2 org visit completion and update rate.
  const pf = { AND: [basePf, { region: { notIn: getRegionNameVariants(HQ_REGION) } }] }
  const [records, totalInteractions, announcements, employeeAnomalyCount, infoAnomalyCount] = await Promise.all([
    prisma.prmRecord.findMany({
      where: { isDeleted: false, relationStatus: { in: ['NORMAL', 'Normal'] }, ...pf },
      select: {
        id: true,
        region: true,
        orgName: true,
        contactName: true,
        stakeholderType: true,
        targetCategory: { select: { name: true } },
        lastConfirmedAt: true,
        latestInteractionDate: true,
        interactions: {
          where: { isDeleted: false },
          select: { date: true, dateDt: true },
        },
        maintainerOrg: true,
      },
      orderBy: { lastConfirmedAt: 'asc' },
    }),
    prisma.interactionLog.count({
      where: { isDeleted: false, record: { isDeleted: false, ...pf } },
    }),
    loadAnnouncements(user),
    prisma.prmRecord.count({ where: { isDeleted: false, relationStatus: { in: ['EMPLOYEE_ANOMALY', 'Owner Inactive', 'Owner Inactive'] }, ...pf } }),
    prisma.prmRecord.count({ where: { isDeleted: false, relationStatus: { in: ['INFO_ANOMALY', 'Incomplete Info'] }, ...pf } }),
  ])

  const normalizedRecords: MARecord[] = records.map(r => ({
    ...r,
    targetCategoryList: isInsufficientTargetName((r as any).targetCategory?.name) ? '' : ((r as any).targetCategory?.name || ''),
    visitDates: ((r as any).interactions || [])
      .map((item: { date?: string | null; dateDt?: Date | null }) => parseVisitDate(item.dateDt || item.date))
      .filter((date: Date | null): date is Date => !!date),
  }))

  const today = nowLocal()
  const quarterStart = getLocalQuarterStart(today)
  const maintainedCount = normalizedRecords.filter(record => isMaintainedWithinWindow(record.lastConfirmedAt, today.getTime())).length
  const visitedInQuarterCount = normalizedRecords.filter(record => hasVisitWithinRange(record, quarterStart, today)).length
  const updatedInQuarterCount = normalizedRecords.filter(record => record.lastConfirmedAt >= quarterStart).length
  const tasks = normalizedRecords
    .map(record => buildTask(record, today))
    .filter((task): task is MADashboardTask => !!task)
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'overdue' ? -1 : 1
      return a.daysUntilDue - b.daysUntilDue
    })

  const overdueCount = tasks.filter(task => task.status === 'overdue').length
  const nearDueCount = tasks.filter(task => task.status === 'near_due').length

  const typeCounts = {
    admin: 0,
    media: 0,
    assoc: 0,
    other: 0,
  }
  normalizedRecords.forEach((record) => {
    typeCounts[getTypeBucket(record.stakeholderType)] += 1
  })

  return {
    workspaceName: buildWorkspaceName(user, normalizedRecords),
    lastUpdatedAt: normalizedRecords.length > 0 ? normalizedRecords[normalizedRecords.length - 1].lastConfirmedAt.toISOString() : null,
    myStats: {
      totalRecords: normalizedRecords.length,
      totalInteractions,
      overdueCount,
      nearDueCount,
      maintenanceRate: calculateMaintenanceRate(normalizedRecords.length, visitedInQuarterCount),
      updateCoverageRate: calculateMaintenanceRate(normalizedRecords.length, updatedInQuarterCount),
      byType: (Object.keys(TYPE_META) as Array<keyof typeof TYPE_META>).map(key => ({
        name: TYPE_META[key].label,
        count: typeCounts[key],
        color: TYPE_META[key].color,
      })),
      byTargetList: buildCountItems(normalizedRecords.map(record => record.targetCategoryList), 10),
    },
    pendingTasks: tasks,
    calendarEvents: buildCalendarEvents(tasks, today),
    announcements,
    anomalyCounts: { employee: employeeAnomalyCount, info: infoAnomalyCount },
  }
}
