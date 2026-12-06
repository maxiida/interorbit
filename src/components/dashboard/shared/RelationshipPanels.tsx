'use client'

// Dashboard panels on the relationship model, shared by the HQ and Region dashboards:
// Key Metrics → Target Coverage → Relationship Mix → Region / Office Comparison.

import { Fragment, useEffect, useState } from 'react'
import { CaretDown as ChevronDown, CaretUp as ChevronUp } from '@phosphor-icons/react'
import DropdownSelect from '@/components/DropdownSelect'
import SectionHeader from './SectionHeader'
import { STRENGTH_COLORS } from '@/lib/relationshipModel'
import type { ComparisonRow, CoverageCard, RelationshipInsights } from '@/lib/dashboard/relationshipInsights'

const METRIC_COLORS = { coverage: '#60A5FA', keyContacts: '#A78BFA', overdue: '#FBBF24', engagement: '#34D399', relationships: '#2DD4BF' }
const tint = (color: string) => ({ '--c': color }) as React.CSSProperties

const fmt = (n: number) => n.toLocaleString('en-US')
const pct = (covered: number, total: number) => (total ? Math.round((covered / total) * 100) : 0)

/** Loads /api/dashboard/relationships for the level the user can see; refetches when the focus filter changes. */
export function useRelationshipInsights(region?: string | null, focus = '', enabled = true) {
  // Remembers which region the data is for: a new region shows a loading state, a new focus keeps the old numbers
  const [loaded, setLoaded] = useState<{ region: string; data: RelationshipInsights | null } | null>(null)
  const setData = (data: RelationshipInsights | null) => setLoaded({ region: region || '', data })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const params = new URLSearchParams()
    if (region) params.set('region', region)
    if (focus) params.set('focus', focus)
    fetch(`/api/dashboard/relationships?${params}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (!cancelled) setData(json) })
      .catch(() => { if (!cancelled) setData(null) })
    return () => { cancelled = true }
  }, [region, focus, enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  return loaded && loaded.region === (region || '') ? loaded.data : null
}

export function KeyMetricsPanel({ data, action, children, title = 'Key Metrics', scope = '' }: { data: RelationshipInsights; action?: React.ReactNode; children?: React.ReactNode; title?: string; /** Extra query for record links, e.g. 'region=HQ' */ scope?: string }) {
  const k = data.keyMetrics
  const coverage = pct(k.targetsCovered, k.targetsTotal)
  return (
    <section className="dashboard-panel panel-section">
      <SectionHeader title={title} border={false} emphasis="section" action={action} />
      <p className="ri-desc">Are the people who matter covered, and are those relationships being kept up?</p>
      <div className="ri-km">
        <div className="ri-card ri-card--metric" style={tint(METRIC_COLORS.coverage)}>
          <div className="ri-km__lbl">Target Coverage</div>
          <div className="ri-km__big">{coverage}%<small>{k.targetsCovered} / {k.targetsTotal} targets</small></div>
          <div className="ri-prog"><span style={{ width: `${coverage}%` }} /></div>
          <div className="ri-km__foot">Covered = at least one <b>Working</b> relationship · {k.targetsTotal - k.targetsCovered} gaps</div>
        </div>
        <div className="ri-card ri-card--metric" style={tint(METRIC_COLORS.keyContacts)}>
          <div className="ri-km__lbl">Key Contacts</div>
          <div className="ri-km__big">{fmt(k.keyContacts)}</div>
          <div className="ri-km__foot">Exec + Senior · <b>{Math.round(k.keyTrustedRate * 100)}%</b> Trusted or better</div>
        </div>
        <div className="ri-card ri-card--metric" style={tint(METRIC_COLORS.overdue)}>
          <div className="ri-km__lbl">Overdue{k.overdue > 0 ? <span className="ri-warn">needs action</span> : null}</div>
          <div className={`ri-km__big${k.overdue > 0 ? ' ri-warn' : ''}`}>{fmt(k.overdue)}</div>
          <div className="ri-km__foot">Key contacts not reached in 60+ days · <a href={`/records?keyContacts=1&overdue=1${scope ? `&${scope}` : ''}`}>Open</a></div>
        </div>
        <div className="ri-card ri-card--metric" style={tint(METRIC_COLORS.relationships)}>
          <div className="ri-km__lbl">Relationships</div>
          <div className="ri-km__big">{fmt(k.relationships)}</div>
          <div className="ri-km__foot">{k.newThisQuarter > 0 ? <><span className="ri-up">+{fmt(k.newThisQuarter)}</span> this quarter</> : 'All relationships in scope'}</div>
        </div>
      </div>
      {children}
    </section>
  )
}

function CoverageCardView({ card }: { card: CoverageCard }) {
  const p = pct(card.covered, card.total)
  return (
    <div className="ri-card ri-cov__card">
      <div className="ri-cov__name"><i style={{ background: card.color }} />{card.label}</div>
      <div className="ri-cov__ratio">{card.covered}<small> / {card.total}</small></div>
      <div className="ri-cov__pct">{p}% covered</div>
      <div className="ri-prog"><span style={{ width: `${p}%`, background: card.color }} /></div>
      <div className="ri-gaps">
        <div className="ri-gaps__t">{card.gaps.length ? 'Biggest gaps' : 'No gaps'}</div>
        {card.gaps.map((gap) => (
          <div key={gap.org} className="ri-gaps__g">
            <span title={gap.org}>{gap.org}</span>
            <em>{gap.strength === null ? 'No one' : gap.strength === 1 ? 'Met' : 'None'}</em>
          </div>
        ))}
      </div>
    </div>
  )
}

export function TargetCoveragePanel({ data }: { data: RelationshipInsights }) {
  const [mode, setMode] = useState<'type' | 'focus'>('type')
  const cards = mode === 'type' ? data.coverage.byType : data.coverage.byFocus
  return (
    <section className="dashboard-panel panel-section">
      <SectionHeader
        title="Target Coverage"
        border={false}
        emphasis="section"
        action={(
          <div className="ri-seg">
            <button type="button" aria-pressed={mode === 'type'} onClick={() => setMode('type')}>By type</button>
            <button type="button" aria-pressed={mode === 'focus'} onClick={() => setMode('focus')}>By focus area</button>
          </div>
        )}
      />
      <p className="ri-desc">Targets are the organizations we should know: set by HQ for national ones, by each region and office for local ones.</p>
      {cards.length ? (
        <div className="ri-cov" style={{ gridTemplateColumns: `repeat(${Math.min(5, Math.max(cards.length, 3))}, minmax(0, 1fr))` }}>
          {cards.map((card) => <CoverageCardView key={card.key} card={card} />)}
        </div>
      ) : (
        <div className="ri-empty">No targets set for this scope yet.</div>
      )}
    </section>
  )
}

function Donut({ groups }: { groups: RelationshipInsights['mix']['byGroup'] }) {
  const total = groups.reduce((sum, g) => sum + g.count, 0) || 1
  const r = 15.915
  let offset = 25
  return (
    <svg width={140} height={140} viewBox="0 0 42 42" aria-hidden="true">
      <circle cx={21} cy={21} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={5} />
      {groups.map((g) => {
        const len = (g.count / total) * 100
        const el = (
          <circle key={g.key} cx={21} cy={21} r={r} fill="none" stroke={g.color} strokeWidth={5}
            strokeDasharray={`${Math.max(0, len - 0.6)} ${100 - len + 0.6}`} strokeDashoffset={offset} />
        )
        offset -= len
        return el
      })}
      <text x={21} y={20.5} textAnchor="middle" fontSize={6} fontWeight={800} fill="#fff">{fmt(total)}</text>
      <text x={21} y={26} textAnchor="middle" fontSize={2.6} fill="rgba(248,250,252,0.6)">relationships</text>
    </svg>
  )
}

export function RelationshipMixPanel({ data, focus, onFocusChange, scope = '' }: { data: RelationshipInsights; focus: string; onFocusChange: (focus: string) => void; scope?: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const max = Math.max(1, ...data.mix.keyStrength.map((k) => k.count))
  return (
    <section className="dashboard-panel panel-section">
      <SectionHeader
        title="Relationship Mix"
        border={false}
        emphasis="section"
        action={(
          <DropdownSelect
            value={focus}
            onChange={onFocusChange}
            options={[{ value: '', label: 'All focus areas' }, ...data.focusOptions.map((f) => ({ value: f, label: f }))]}
            ariaLabel="Focus area"
            style={{ width: 180 }}
          />
        )}
      />
      <p className="ri-desc">What kinds of organizations we know, and how close we are to the people who matter most.</p>
      <div className="ri-mix">
        <div className="ri-card">
          <div className="ri-sub">By type</div>
          <div className="ri-donut">
            <Donut groups={data.mix.byGroup} />
            <div className="ri-legend">
              {data.mix.byGroup.map((g) => (
                <div key={g.key}>
                  <button type="button" className="ri-legend__row" aria-expanded={open === g.key} onClick={() => setOpen(open === g.key ? null : g.key)}>
                    <span><i style={{ background: g.color }} />{g.label}</span>
                    <b>{fmt(g.count)}</b>
                  </button>
                  {open === g.key && (
                    <div className="ri-legend__kids">
                      {g.types.map((t) => (
                        <a key={t.short} href={`/records?relType=${encodeURIComponent(t.short)}${scope ? `&${scope}` : ''}`}><span>{t.short}</span><span>{fmt(t.count)}</span></a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="ri-card">
          <div className="ri-sub">How close we are to key contacts <span>Exec + Senior · {fmt(data.mix.keyTotal)}</span></div>
          <div className="ri-kc">
            {data.mix.keyStrength.map((k) => (
              <div key={k.value} className="ri-kc__r" style={tint(STRENGTH_COLORS[k.value])}>
                <span><span className="ri-dots">{'●'.repeat(k.value)}{'○'.repeat(4 - k.value)}</span>{k.short}</span>
                <div className="ri-kc__track"><span style={{ width: `${(k.count / max) * 100}%` }} /></div>
                <b>{fmt(k.count)}</b>
              </div>
            ))}
          </div>
          {data.mix.weakKeyCount > 0 && (
            <div className="ri-callout">
              <span><b>{fmt(data.mix.weakKeyCount)} key contacts</b> we have only met once or never met.</span>
              <a href={`/records?keyContacts=1&strength=Met,None${scope ? `&${scope}` : ''}`}>View list →</a>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

function CoverageCell({ row }: { row: ComparisonRow }) {
  if (!row.targetsTotal) return <span className="ri-dim">No targets</span>
  const p = pct(row.targetsCovered, row.targetsTotal)
  return (
    <span className="ri-minibar" title={`${row.targetsCovered} / ${row.targetsTotal} targets`}>
      <b>{p}%</b>
      <span className="ri-prog"><span style={{ width: `${p}%` }} /></span>
      <em>{row.targetsCovered} / {row.targetsTotal}</em>
    </span>
  )
}

function MetricCell({ value, max, color, text }: { value: number; max: number; color: string; text?: string }) {
  return (
    <span className="ri-metric" style={tint(color)}>
      <b>{text ?? fmt(value)}</b>
      <span><i style={{ width: `${max ? (value / max) * 100 : 0}%` }} /></span>
    </span>
  )
}

function MetricCells({ row, rows }: { row: ComparisonRow; rows: ComparisonRow[] }) {
  const max = (key: 'keyContacts' | 'overdue' | 'relationships') => Math.max(1, ...rows.map((r) => r[key]))
  return (
    <>
      <td className="ri-num"><MetricCell value={row.keyContacts} max={max('keyContacts')} color={METRIC_COLORS.keyContacts} /></td>
      <td className="ri-num"><MetricCell value={row.overdue} max={max('overdue')} color={METRIC_COLORS.overdue} /></td>
      <td className="ri-num"><MetricCell value={row.engagementRate} max={1} color={METRIC_COLORS.engagement} text={`${Math.round(row.engagementRate * 100)}%`} /></td>
      <td className="ri-num"><MetricCell value={row.relationships} max={max('relationships')} color={METRIC_COLORS.relationships} /></td>
    </>
  )
}

/** Panel wrapper (title + optional action) around the ranked comparison table. */
export function ComparisonPanel({ rows, hqRow, label, title, action, recordsHref }: {
  rows: ComparisonRow[]
  hqRow?: ComparisonRow | null
  label: 'Region' | 'Office'
  title: string
  action?: React.ReactNode
  recordsHref?: (row: ComparisonRow) => string
}) {
  const href = recordsHref ?? ((row: ComparisonRow) => `/records?${label === 'Region' ? 'region' : 'ownerOrgName'}=${encodeURIComponent(row.name)}`)
  return (
    <section className="dashboard-panel panel-section">
      <SectionHeader title={title} border={false} emphasis="section" action={action} />
      <ComparisonTable rows={rows} hqRow={hqRow} label={label} recordsHref={href} />
    </section>
  )
}

type SortKey = 'name' | 'coverage' | 'keyContacts' | 'overdue' | 'engagementRate' | 'relationships'
type RankKey = Exclude<SortKey, 'name'>

/** Value used for sorting and ranking. Coverage and engagement use the whole percent that is shown, so rows that
 *  read "50%" tie. Null = cannot be ranked (a row without targets has no coverage). */
const RANK_VALUE: Record<RankKey, (row: ComparisonRow) => number | null> = {
  coverage: (row) => (row.targetsTotal ? Math.round((row.targetsCovered / row.targetsTotal) * 100) : null),
  keyContacts: (row) => row.keyContacts,
  overdue: (row) => row.overdue,
  engagementRate: (row) => Math.round(row.engagementRate * 100),
  relationships: (row) => row.relationships,
}

/** The direction in which rank 1 comes first: highest wins, except Overdue where fewest wins. */
const BEST_FIRST: Record<RankKey, 'asc' | 'desc'> = {
  coverage: 'desc', keyContacts: 'desc', overdue: 'asc', engagementRate: 'desc', relationships: 'desc',
}

const SORT_LABEL: Record<RankKey, string> = {
  coverage: 'Target Coverage', keyContacts: 'Key Contacts', overdue: 'Overdue', engagementRate: 'Engagement', relationships: 'Relationships',
}

/**
 * Standard competition ranking ("1, 2, 2, 4"): rows with the same value share a rank and the next rank skips
 * ahead. HQ is held out of the ranking, and so is any row the metric does not apply to.
 */
function computeRanks(rows: ComparisonRow[], key: RankKey) {
  const value = RANK_VALUE[key]
  const ranked = rows.filter((r) => value(r) !== null)
  const best = BEST_FIRST[key] === 'desc' ? -1 : 1
  ranked.sort((a, b) => ((value(a) as number) - (value(b) as number)) * best)
  const ranks = new Map<string, { rank: number; tied: boolean }>()
  ranked.forEach((row, i) => {
    const same = i > 0 && value(ranked[i - 1]) === value(row)
    const rank = same ? ranks.get(ranked[i - 1].name)!.rank : i + 1
    ranks.set(row.name, { rank, tied: false })
  })
  const count = new Map<number, number>()
  ranks.forEach((r) => count.set(r.rank, (count.get(r.rank) || 0) + 1))
  ranks.forEach((r) => { r.tied = (count.get(r.rank) || 0) > 1 })
  return ranks
}

function RowDetails({ row, recordsHref, onOpen, openLabel }: { row: ComparisonRow; recordsHref: string; onOpen?: () => void; openLabel?: string }) {
  const groupTotal = row.byGroup.reduce((sum, g) => sum + g.count, 0) || 1
  const keyMax = Math.max(1, ...row.keyStrength.map((k) => k.count))
  return (
    <div className="ri-rowd">
      <div>
        <div className="ri-sub">Biggest gaps</div>
        {row.gaps.length === 0 ? (
          <div className="ri-dim">{row.targetsTotal ? 'Every target is covered' : 'No targets set'}</div>
        ) : row.gaps.map((gap) => (
          <div key={gap.org} className="ri-gaps__g">
            <span title={gap.org}>{gap.org}</span>
            <em>{gap.strength === null ? 'No one' : gap.strength === 1 ? 'Met' : 'None'}</em>
          </div>
        ))}
      </div>
      <div>
        <div className="ri-sub">By type</div>
        <div className="ri-stack">
          {row.byGroup.map((g) => <span key={g.key} title={`${g.label}: ${fmt(g.count)}`} style={{ width: `${(g.count / groupTotal) * 100}%`, background: g.color }} />)}
        </div>
        <div className="ri-rowd__legend">
          {row.byGroup.map((g) => <span key={g.key}><i style={{ background: g.color }} />{g.label} <b>{fmt(g.count)}</b></span>)}
        </div>
      </div>
      <div>
        <div className="ri-sub">Key contacts by strength</div>
        <div className="ri-kc">
          {row.keyStrength.map((k) => (
            <div key={k.value} className="ri-kc__r" style={tint(STRENGTH_COLORS[k.value])}>
              <span><span className="ri-dots">{'●'.repeat(k.value)}{'○'.repeat(4 - k.value)}</span>{k.short}</span>
              <div className="ri-kc__track"><span style={{ width: `${(k.count / keyMax) * 100}%` }} /></div>
              <b>{fmt(k.count)}</b>
            </div>
          ))}
        </div>
        {onOpen
          ? <button type="button" className="ri-rowd__link" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', cursor: 'pointer' }} onClick={onOpen}>{openLabel ?? 'Open'} →</button>
          : <a className="ri-rowd__link" href={recordsHref}>Open relationships →</a>}
      </div>
    </div>
  )
}

/**
 * The comparison table with ranked, sortable columns and a details row per region / office (gaps, type mix,
 * key-contact strength). Used on the HQ Regions and Local tabs and the Region Offices tab.
 * Rank 1 is the best row for the column it is sorted by; ties share a rank and are ordered by relationship
 * count, then name.
 */
export function ComparisonTable({ rows, hqRow, label, recordsHref, onOpenRow, openLabel }: {
  rows: ComparisonRow[]
  hqRow?: ComparisonRow | null
  label: 'Region' | 'Office'
  recordsHref: (row: ComparisonRow) => string
  /** Replaces the "Open relationships" link, e.g. to jump from a region to its offices (not offered for the HQ row) */
  onOpenRow?: (row: ComparisonRow) => void
  openLabel?: string | ((row: ComparisonRow) => string)
}) {
  const [sortKey, setSortKey] = useState<SortKey>('coverage')
  const [dir, setDir] = useState<'asc' | 'desc'>('desc')
  const [open, setOpen] = useState<string | null>(null)
  // Sorting by name has no ranking of its own, so the rank column keeps following Target Coverage
  const rankKey: RankKey = sortKey === 'name' ? 'coverage' : sortKey
  const ranks = computeRanks(rows, rankKey)
  const sorted = [...rows].sort((a, b) => {
    const f = dir === 'asc' ? 1 : -1
    if (sortKey === 'name') return a.name.localeCompare(b.name, 'en-US') * f
    const va = RANK_VALUE[sortKey](a)
    const vb = RANK_VALUE[sortKey](b)
    // Rows the metric does not apply to always go last
    if (va === null || vb === null) return va === vb ? a.name.localeCompare(b.name, 'en-US') : va === null ? 1 : -1
    return (va - vb) * f || b.relationships - a.relationships || a.name.localeCompare(b.name, 'en-US')
  })
  const all = hqRow ? [hqRow, ...sorted] : sorted
  const sortBy = (key: SortKey) => {
    if (key === sortKey) setDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(key); setDir(key === 'name' ? 'asc' : BEST_FIRST[key]) }
  }
  const header = (text: string, key: SortKey, num = false) => {
    const Icon = dir === 'asc' ? ChevronUp : ChevronDown
    return (
      <th className={num ? 'ri-num' : undefined} aria-sort={sortKey === key ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button type="button" className={`ri-sort${sortKey === key ? ' ri-sort--on' : ''}`} onClick={() => sortBy(key)}>
          {text}{sortKey === key && <Icon size={12} />}
        </button>
      </th>
    )
  }
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="ri-table">
        <thead>
          <tr>
            <th className="ri-rank-th" title={`Ranked by ${SORT_LABEL[rankKey]}`}>#</th>
            {header(label, 'name')}
            {header('Target Coverage', 'coverage')}
            {header('Key Contacts', 'keyContacts', true)}
            {header('Overdue', 'overdue', true)}
            {header('Engagement', 'engagementRate', true)}
            {header('Relationships', 'relationships', true)}
            <th className="ri-num" style={{ width: 96 }}>Details</th>
          </tr>
        </thead>
        <tbody>
          {all.length === 0 ? (
            <tr><td colSpan={8} className="ri-empty">No data in this scope</td></tr>
          ) : all.map((row) => {
            const expanded = open === row.name
            const toggle = () => setOpen(expanded ? null : row.name)
            const rank = ranks.get(row.name)
            return (
              <Fragment key={row.name}>
                <tr style={{ cursor: 'pointer' }} onClick={toggle}>
                  <td className="ri-rank-td">
                    {rank ? (
                      <span
                        className={`ri-rank${rank.rank <= 3 ? ` ri-rank--${rank.rank}` : ''}`}
                        title={rank.tied ? `Tied for #${rank.rank} in ${SORT_LABEL[rankKey]}` : `#${rank.rank} in ${SORT_LABEL[rankKey]}`}
                      >{rank.rank}</span>
                    ) : <span className="ri-dim">{'\u2014'}</span>}
                  </td>
                  <td><b>{row.name === 'HQ' ? 'HQ (held at HQ)' : row.name}</b></td>
                  <td><CoverageCell row={row} /></td>
                  <MetricCells row={row} rows={all} />
                  <td className="ri-num">
                    <button type="button" className="btn btn-secondary btn-sm" aria-expanded={expanded}
                      onClick={(e) => { e.stopPropagation(); toggle() }} style={{ minWidth: 78, paddingLeft: 10, paddingRight: 10 }}>
                      {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      Details
                    </button>
                  </td>
                </tr>
                {expanded && (
                  <tr className="ri-rowd__tr">
                    <td colSpan={8}><RowDetails row={row} recordsHref={recordsHref(row)} onOpen={onOpenRow && row.name !== 'HQ' ? () => onOpenRow(row) : undefined} openLabel={typeof openLabel === 'function' ? openLabel(row) : openLabel} /></td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
