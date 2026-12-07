import { NextRequest, NextResponse } from 'next/server'
import { publicErrorMessage } from '@/lib/apiErrors'
import prisma from '@/lib/prisma'
import { buildPermissionFilter, getSession } from '@/lib/auth'
import { USE_DB } from '@/lib/db'
import { HQ_REGION } from '@/lib/constants'
import {
  buildLocalTodos,
  buildRelationshipInsights,
  scaleInsights,
  type TodoRecord,
  type InsightRecord,
  type RelationshipTarget,
} from '@/lib/dashboard/relationshipInsights'
import { HELIX_TARGETS } from '@/lib/mock/helixTargets'
import { MOCK_DASHBOARD_SCALE } from '@/lib/mock/dashboardData'
import { listMockInteractions, listMockRecords } from '@/lib/mock/runtimeStore'
import { decorateMockRecord } from '@/lib/mock/recordDisplay'
import { MOCK_ROLE_COOKIE, MOCK_SIM_REGION, filterByMockRole, parseMockRole } from '@/lib/mockRole'
import { relationshipFields } from '@/lib/relationshipView'
import { relationshipSourceFromRow } from '@/lib/relationshipPersist'
import { isRegionRole } from '@/lib/userRole'

// GET /api/dashboard/relationships?region=&focus=
// Key Metrics, Target Coverage, Relationship Mix and the comparison table for the level the user can see:
// HQ = everything (grouped by region), Region = its region (grouped by office). HQ may pass ?region= to look at
// one region the way its region head does.

function toInsightRecord(record: any): TodoRecord {
  return {
    ...relationshipFields(record),
    id: record.id,
    contactName: record.contactName,
    nextStep: record.nextStep,
    nextStepDue: record.nextStepDue,
    orgName: record.orgName,
    region: record.region,
    createdAt: record.createdAt,
  }
}

/** One office's own view: real counts (it matches the list it links to), plus the to-do lists. */
function localPayload(records: TodoRecord[], targets: RelationshipTarget[]) {
  return { ...buildRelationshipInsights(records, targets, { groupBy: null }), todos: buildLocalTodos(records, targets) }
}

/** Targets in scope: national ones for HQ, plus the region's (or only the region's for a region view). */
function scopeTargets(targets: RelationshipTarget[], region: string | null) {
  return region ? targets.filter((t) => t.region === region) : targets
}

/**
 * The Helix target list only spells out the regions the demo walks through. For the other regions, the
 * organizations in their sample records plus one nobody knows yet stand in, so the map has no blank states.
 */
function withSampleTargets(records: InsightRecord[]): RelationshipTarget[] {
  const listed = new Set(HELIX_TARGETS.map((t) => t.region))
  const extra: RelationshipTarget[] = []
  const seen = new Set<string>()
  records.forEach((r) => {
    const region = r.region || ''
    const org = (r.orgName || '').trim()
    if (!region || !org || listed.has(region) || seen.has(`${region}|${org}`)) return
    if (!seen.has(region)) {
      seen.add(region)
      extra.push({ org: `${region} Economic Development Council`, type: 'Association', region, office: r.office, focus: ['Workforce'] })
    }
    seen.add(`${region}|${org}`)
    extra.push({ org, type: r.relType, region, office: r.office, focus: r.focusAreas })
  })
  return [...HELIX_TARGETS, ...extra]
}

export async function GET(request: NextRequest) {
  const user = await getSession()
  const focus = request.nextUrl.searchParams.get('focus') || ''
  const requestedRegion = request.nextUrl.searchParams.get('region') || ''

  if (!USE_DB || user?.isMock) {
    const mockRole = parseMockRole(request.cookies.get(MOCK_ROLE_COOKIE)?.value)
    if (mockRole === 'LOCAL') {
      const all = listMockRecords().filter((r) => !r.isDeleted)
      const mine = filterByMockRole(all, mockRole).map((r) => toInsightRecord(decorateMockRecord(r, all, listMockInteractions(r.id).map((i) => i.date))))
      const offices = new Set(mine.map((r) => r.office))
      return NextResponse.json(localPayload(mine, HELIX_TARGETS.filter((t) => offices.has(t.office))))
    }
    const region = mockRole === 'REGION' ? MOCK_SIM_REGION : requestedRegion || null
    const all = listMockRecords().filter((r) => !r.isDeleted)
    const visible = filterByMockRole(all, mockRole).filter((r) => !region || r.region === region)
    const records = visible.map((r) => toInsightRecord(decorateMockRecord(r, all, listMockInteractions(r.id).map((i) => i.date))))
    const insights = buildRelationshipInsights(records, scopeTargets(withSampleTargets(records), region), { groupBy: region ? 'office' : 'region', focus })
    const regionTotal = (name: string) => (name === HQ_REGION ? MOCK_DASHBOARD_SCALE.hq : MOCK_DASHBOARD_SCALE.region(name))
    const countIn = (name: string) => visible.filter((r) => r.region === name).length || 1
    const overall = region ? regionTotal(region) / countIn(region) : MOCK_DASHBOARD_SCALE.total / (visible.length || 1)
    return NextResponse.json(scaleInsights(insights, overall, (name) => (region ? overall : regionTotal(name) / countIn(name))))
  }

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const isLocal = !isRegionRole(user.role) && user.role !== 'HQ'

  try {
    const region = isRegionRole(user.role) ? user.effectiveRegion : isLocal ? null : requestedRegion || null
    const rows = await prisma.prmRecord.findMany({
      where: { isDeleted: false, ...(await buildPermissionFilter(user)), ...(region ? { region } : {}) },
      select: {
        id: true, contactName: true, orgName: true, region: true, maintainer: true, stakeholderType: true, adminLevel: true,
        titleLevel: true, contactTitle: true, totalInteractions: true, latestInteractionDate: true, createdAt: true,
        relType: true, contactLevel: true, stance: true, focusAreas: true, connections: true, nextStep: true, nextStepDue: true,
        targetCategory: { select: { name: true } }, ownerOrg: { select: { orgName: true } },
      },
    })
    const records = rows.map((r) => toInsightRecord(relationshipSourceFromRow({ ...r, ownerOrgName: r.ownerOrg?.orgName, targetCategoryList: r.targetCategory?.name || '' })))
    // No target list is stored yet: until one is, every organization where we know a key contact is treated as a
    // target, so coverage reads "share of key organizations with a Working relationship".
    const seen = new Set<string>()
    const targets: RelationshipTarget[] = []
    records.forEach((r) => {
      const org = (r.orgName || '').trim()
      if (!r.keyContact || !org || seen.has(org.toLowerCase())) return
      seen.add(org.toLowerCase())
      targets.push({ org, type: r.relType, region: r.region || '', office: r.office, focus: r.focusAreas })
    })
    if (isLocal) return NextResponse.json(localPayload(records, targets))
    return NextResponse.json(buildRelationshipInsights(records, targets, { groupBy: region ? 'office' : 'region', focus }))
  } catch (error) {
    console.error('Relationship dashboard failed to load:', error)
    return NextResponse.json({ error: publicErrorMessage('Relationship dashboard failed to load', error) }, { status: 500 })
  }
}
