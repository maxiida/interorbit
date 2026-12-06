// HQ / Region dashboard panels built on the relationship model: Key Metrics, Target Coverage, Relationship Mix and
// the Region / Office comparison. One calculation for every level; the caller passes the records and targets the
// user is allowed to see (HQ = everything, Region = its region, Local = its office).

import {
  COVERED_STRENGTH,
  RELATIONSHIP_STRENGTHS,
  RELATIONSHIP_TYPES,
  TYPE_GROUPS,
  typeGroupOf,
  type RelationshipStrength,
  type TypeGroup,
} from '@/lib/relationshipModel'

export interface RelationshipTarget {
  org: string
  type: string
  /** 'HQ' for national targets, otherwise the region name */
  region: string
  office: string
  focus: string[]
}

/** The fields the panels read from each record (the list API's shape). */
export interface InsightRecord {
  orgName?: string | null
  region?: string | null
  office: string
  relType: string
  typeGroup: TypeGroup
  keyContact: boolean
  strength: RelationshipStrength
  focusAreas: string[]
  overdue: boolean
  daysSinceContact: number | null
  createdAt?: string | Date | null
}

export interface CoverageGap {
  org: string
  /** Best strength we have there, null when nobody knows anyone */
  strength: RelationshipStrength | null
}

export interface CoverageCard {
  key: string
  label: string
  color: string
  covered: number
  total: number
  gaps: CoverageGap[]
}

export interface ComparisonRow {
  name: string
  targetsCovered: number
  targetsTotal: number
  keyContacts: number
  overdue: number
  /** Share of relationships with an interaction this quarter */
  engagementRate: number
  relationships: number
  /** Up to five targets without a Working relationship, biggest gap first */
  gaps: CoverageGap[]
  /** Relationships by type group, for the row's details */
  byGroup: { key: TypeGroup; label: string; color: string; count: number }[]
  /** Key contacts by strength, strongest first */
  keyStrength: { value: RelationshipStrength; short: string; count: number }[]
}

export interface RelationshipInsights {
  keyMetrics: {
    targetsCovered: number
    targetsTotal: number
    keyContacts: number
    /** Share of key contacts at Trusted or Advocate */
    keyTrustedRate: number
    overdue: number
    relationships: number
    newThisQuarter: number
  }
  coverage: { byType: CoverageCard[]; byFocus: CoverageCard[] }
  mix: {
    byGroup: { key: TypeGroup; label: string; color: string; count: number; types: { short: string; count: number }[] }[]
    keyStrength: { value: RelationshipStrength; short: string; count: number }[]
    keyTotal: number
    /** Key contacts we have only met or never met */
    weakKeyCount: number
  }
  /** Regions (HQ view) or offices (Region view); empty for a single office */
  rows: ComparisonRow[]
  /** HQ-held relationships, shown apart from the regions (HQ view only) */
  hqRow: ComparisonRow | null
  focusOptions: string[]
}

const norm = (value?: string | null) => (value || '').trim().toLowerCase()

function quarterStartDaysAgo(now = new Date()) {
  const start = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1)
  return Math.floor((now.getTime() - start.getTime()) / 86_400_000)
}

function coverageOf(targets: RelationshipTarget[], records: InsightRecord[]) {
  const best = new Map<string, RelationshipStrength>()
  records.forEach((r) => {
    const key = norm(r.orgName)
    if (key && (best.get(key) ?? -1) < r.strength) best.set(key, r.strength)
  })
  let covered = 0
  const gaps: CoverageGap[] = []
  targets.forEach((target) => {
    const strength = best.get(norm(target.org))
    if (strength !== undefined && strength >= COVERED_STRENGTH) covered += 1
    else gaps.push({ org: target.org, strength: strength ?? null })
  })
  // Biggest gaps first: nobody there at all, then "met once"
  gaps.sort((a, b) => (a.strength ?? -1) - (b.strength ?? -1))
  return { covered, total: targets.length, gaps }
}

function comparisonRow(name: string, records: InsightRecord[], targets: RelationshipTarget[], engagedWithin: number): ComparisonRow {
  const cov = coverageOf(targets, records)
  return {
    name,
    targetsCovered: cov.covered,
    targetsTotal: cov.total,
    keyContacts: records.filter((r) => r.keyContact).length,
    overdue: records.filter((r) => r.keyContact && r.overdue).length,
    engagementRate: records.length ? records.filter((r) => r.daysSinceContact !== null && r.daysSinceContact <= engagedWithin).length / records.length : 0,
    relationships: records.length,
    gaps: cov.gaps.slice(0, 5),
    byGroup: (Object.keys(TYPE_GROUPS) as TypeGroup[])
      .map((g) => ({ key: g, label: TYPE_GROUPS[g].label, color: TYPE_GROUPS[g].color, count: records.filter((r) => r.typeGroup === g).length }))
      .filter((g) => g.count > 0),
    keyStrength: [...RELATIONSHIP_STRENGTHS].reverse().map((st) => ({
      value: st.value,
      short: st.short,
      count: records.filter((r) => r.keyContact && r.strength === st.value).length,
    })),
  }
}

/** The Local dashboard's three short lists. */
export interface LocalTodos {
  call: { id: number; name: string; org: string; days: number | null }[]
  followUps: { id: number; name: string; task: string; due: string }[]
  gaps: { org: string; type: string; strength: RelationshipStrength | null }[]
  followUpsDue: number
}

export interface TodoRecord extends InsightRecord {
  id: number
  contactName?: string | null
  nextStep?: string | null
  nextStepDue?: string | null
}

export function buildLocalTodos(records: TodoRecord[], targets: RelationshipTarget[]): LocalTodos {
  const call = records
    .filter((r) => r.keyContact && r.overdue)
    .sort((a, b) => (b.daysSinceContact ?? 9999) - (a.daysSinceContact ?? 9999))
    .map((r) => ({ id: r.id, name: r.contactName || 'Unnamed', org: r.orgName || '', days: r.daysSinceContact }))
  // Due this week or already late
  const horizon = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
  const due = records
    .filter((r) => r.nextStep && r.nextStepDue && r.nextStepDue <= horizon)
    .sort((a, b) => String(a.nextStepDue).localeCompare(String(b.nextStepDue)))
    .map((r) => ({ id: r.id, name: r.contactName || 'Unnamed', task: String(r.nextStep), due: String(r.nextStepDue) }))
  const typeByOrg = new Map(targets.map((t) => [t.org, t.type]))
  const gaps = coverageOf(targets, records).gaps.map((g) => ({ ...g, type: typeByOrg.get(g.org) || '' }))
  return { call: call.slice(0, 5), followUps: due.slice(0, 5), gaps: gaps.slice(0, 5), followUpsDue: due.length }
}

export function buildRelationshipInsights(
  allRecords: InsightRecord[],
  targets: RelationshipTarget[],
  options: { groupBy: 'region' | 'office' | null; focus?: string },
): RelationshipInsights {
  const engagedWithin = quarterStartDaysAgo()
  const focus = options.focus || ''
  const records = focus ? allRecords.filter((r) => r.focusAreas.includes(focus)) : allRecords
  const keyRecords = allRecords.filter((r) => r.keyContact)
  const total = coverageOf(targets, allRecords)

  const groups = (Object.keys(TYPE_GROUPS) as TypeGroup[]).filter((g) => g !== 'other')
  const byType: CoverageCard[] = groups.map((g) => {
    const cov = coverageOf(targets.filter((t) => typeGroupOf(t.type) === g), allRecords)
    return { key: g, label: TYPE_GROUPS[g].label, color: TYPE_GROUPS[g].color, ...cov, gaps: cov.gaps.slice(0, 3) }
  }).filter((card) => card.total > 0)

  const focusCounts = new Map<string, number>()
  targets.forEach((t) => t.focus.forEach((f) => focusCounts.set(f, (focusCounts.get(f) || 0) + 1)))
  const focusColors = ['#4f8dff', '#22c5d6', '#34d399', '#818cf8', '#f59e0b']
  const byFocus: CoverageCard[] = Array.from(focusCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([area], i) => {
      const cov = coverageOf(targets.filter((t) => t.focus.includes(area)), allRecords)
      return { key: area, label: area, color: focusColors[i % focusColors.length], ...cov, gaps: cov.gaps.slice(0, 3) }
    })

  const byGroup = (Object.keys(TYPE_GROUPS) as TypeGroup[]).map((g) => {
    const inGroup = records.filter((r) => r.typeGroup === g)
    const typeCounts = new Map<string, number>()
    inGroup.forEach((r) => typeCounts.set(r.relType, (typeCounts.get(r.relType) || 0) + 1))
    const order = RELATIONSHIP_TYPES.map((t) => t.short)
    return {
      key: g,
      label: TYPE_GROUPS[g].label,
      color: TYPE_GROUPS[g].color,
      count: inGroup.length,
      types: Array.from(typeCounts.entries())
        .map(([short, count]) => ({ short, count }))
        .sort((a, b) => b.count - a.count || order.indexOf(a.short) - order.indexOf(b.short)),
    }
  }).filter((g) => g.count > 0)

  const mixKey = records.filter((r) => r.keyContact)
  const keyStrength = [...RELATIONSHIP_STRENGTHS].reverse().map((s) => ({
    value: s.value,
    short: s.short,
    count: mixKey.filter((r) => r.strength === s.value).length,
  }))

  let rows: ComparisonRow[] = []
  let hqRow: ComparisonRow | null = null
  if (options.groupBy) {
    const keyOf = (r: { region?: string | null; office?: string }) => (options.groupBy === 'region' ? r.region || '' : r.office || '')
    const names = new Set<string>()
    allRecords.forEach((r) => names.add(keyOf(r)))
    targets.forEach((t) => names.add(options.groupBy === 'region' ? t.region : t.office))
    rows = Array.from(names)
      .filter(Boolean)
      .map((name) => comparisonRow(
        name,
        allRecords.filter((r) => keyOf(r) === name),
        targets.filter((t) => (options.groupBy === 'region' ? t.region : t.office) === name),
        engagedWithin,
      ))
      .sort((a, b) => b.relationships - a.relationships)
    if (options.groupBy === 'region') {
      hqRow = rows.find((r) => r.name === 'HQ') || null
      rows = rows.filter((r) => r.name !== 'HQ')
    }
  }

  const quarterStart = Date.now() - engagedWithin * 86_400_000
  return {
    keyMetrics: {
      targetsCovered: total.covered,
      targetsTotal: total.total,
      keyContacts: keyRecords.length,
      keyTrustedRate: keyRecords.length ? keyRecords.filter((r) => r.strength >= 3).length / keyRecords.length : 0,
      overdue: keyRecords.filter((r) => r.overdue).length,
      relationships: allRecords.length,
      newThisQuarter: allRecords.filter((r) => r.createdAt && new Date(r.createdAt).getTime() >= quarterStart).length,
    },
    coverage: { byType, byFocus },
    mix: {
      byGroup,
      keyStrength,
      keyTotal: mixKey.length,
      weakKeyCount: mixKey.filter((r) => r.strength <= 1).length,
    },
    rows,
    hqRow,
    focusOptions: Array.from(new Set(allRecords.flatMap((r) => r.focusAreas))).sort(),
  }
}

/**
 * Mock dashboards show a national-size company (the hero numbers and the map come from synthetic data at that
 * scale), while the sample records are only ~100 rows. This keeps the shape the sample records give (ratios,
 * distributions, gap names) and scales the counts to the synthetic totals so the page reads as one company.
 * Targets are not scaled: a target list really is a few dozen organizations per level.
 */
export function scaleInsights(
  insights: RelationshipInsights,
  overallFactor: number,
  rowFactor: (name: string) => number,
): RelationshipInsights {
  const s = (value: number, factor = overallFactor) => Math.round(value * factor)
  const byGroup = insights.mix.byGroup.map((g) => ({ ...g, count: s(g.count), types: g.types.map((t) => ({ ...t, count: s(t.count) })) }))
  // Rounding each group separately can drift by one or two; the largest group absorbs it so the totals agree
  const mixTotal = insights.mix.byGroup.reduce((sum, g) => sum + g.count, 0)
  if (byGroup.length) {
    const largest = byGroup.reduce((a, b) => (b.count > a.count ? b : a))
    largest.count += s(mixTotal) - byGroup.reduce((sum, g) => sum + g.count, 0)
  }
  const scaleRow = (row: ComparisonRow): ComparisonRow => {
    const f = rowFactor(row.name)
    return {
      ...row,
      keyContacts: s(row.keyContacts, f),
      overdue: s(row.overdue, f),
      relationships: s(row.relationships, f),
      byGroup: row.byGroup.map((g) => ({ ...g, count: s(g.count, f) })),
      keyStrength: row.keyStrength.map((k) => ({ ...k, count: s(k.count, f) })),
    }
  }
  return {
    ...insights,
    keyMetrics: {
      ...insights.keyMetrics,
      keyContacts: s(insights.keyMetrics.keyContacts),
      overdue: s(insights.keyMetrics.overdue),
      relationships: s(insights.keyMetrics.relationships),
      newThisQuarter: s(insights.keyMetrics.newThisQuarter),
    },
    mix: {
      byGroup,
      keyStrength: insights.mix.keyStrength.map((k) => ({ ...k, count: s(k.count) })),
      keyTotal: s(insights.mix.keyTotal),
      weakKeyCount: s(insights.mix.weakKeyCount),
    },
    rows: insights.rows.map(scaleRow),
    hqRow: insights.hqRow ? scaleRow(insights.hqRow) : null,
  }
}
